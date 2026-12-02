import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, EntityManager } from 'typeorm';
import type { CreateCaseLinkedInvoicesDto } from '../dto/case-linked-invoice.dto';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { buildErpFieldWrite } from '../helpers/case-erp-field.helper';
import { refreshCaseDebts } from '../legacy-source/legacy-case-config.mirror';
import {
  deleteLegacyLinkedInvoice,
  insertLegacyLinkedInvoices,
  LegacyLinkedInvoice,
  lockLegacyLinkedInvoice,
  refreshLegacyOjDebtFlag,
} from '../legacy-source/legacy-case-linked-invoice.writer';
import { CaseCommandService } from './case-command.service';

export interface CaseLinkResult {
  created: LegacyLinkedInvoice[];
  skippedInvoiceIds: string[];
  /** Giá trị mới của cờ công nợ khi phiếu OJ đổi cờ; `null` là không đổi. */
  excludeFromDebt: boolean | null;
}

export interface CaseUnlinkResult {
  removed: LegacyLinkedInvoice;
  excludeFromDebt: boolean | null;
}

/**
 * Gắn, gỡ hóa đơn liên kết của phiếu đồng bộ KGara. Ghi bảng V1 (quyết định Q1); phiếu OJ đổi cờ
 * công nợ ở cả V1 và V2 trong cùng transaction có khóa phiếu, rồi dựng lại sổ nợ sau khi commit.
 * Tiền V2 không phụ thuộc liên kết nên không tính lại.
 */
@Injectable()
export class CaseLinkedInvoiceCommandService {
  private readonly logger = new Logger(CaseLinkedInvoiceCommandService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
    private readonly moduleRef: ModuleRef,
  ) {}

  link(
    branchId: string | undefined,
    caseId: string,
    dto: CreateCaseLinkedInvoicesDto,
  ): Promise<CaseLinkResult> {
    return this.run(branchId, caseId, async (m) => {
      const result = await insertLegacyLinkedInvoices(m, caseId, dto.items);
      const excludeFromDebt = result.created.length
        ? await refreshLegacyOjDebtFlag(m, caseId)
        : null;
      return { ...result, excludeFromDebt };
    });
  }

  unlink(
    branchId: string | undefined,
    caseId: string,
    linkedId: string,
  ): Promise<CaseUnlinkResult> {
    return this.run(branchId, caseId, async (m) => {
      const removed = await lockLegacyLinkedInvoice(m, caseId, linkedId);
      if (!removed) {
        throw new NotFoundException(
          'Không tìm thấy liên kết hóa đơn của vụ việc.',
        );
      }
      await deleteLegacyLinkedInvoice(m, caseId, linkedId);
      return {
        removed,
        excludeFromDebt: await refreshLegacyOjDebtFlag(m, caseId),
      };
    });
  }

  private async run<T extends { excludeFromDebt: boolean | null }>(
    branchId: string | undefined,
    caseId: string,
    work: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    const result = await this.dataSource.transaction(async (m) => {
      const current = await this.cases.findOwned(m, branchId, caseId, true);
      if (current.origin !== CaseOrigin.KGARA_SYNC) {
        throw new BadRequestException(
          'Phiếu nhập tay chưa hỗ trợ hóa đơn liên kết.',
        );
      }
      const out = await work(m);
      if (out.excludeFromDebt !== null) {
        await writeDebtFlag(m, current, out.excludeFromDebt);
      }
      return out;
    });
    if (result.excludeFromDebt !== null) {
      await refreshCaseDebts(this.moduleRef, this.logger, caseId);
    }
    return result;
  }
}

/** Cờ công nợ là field ERP: ghi cột, snapshot theo giá trị mới, bỏ dấu sửa đè (như cấu hình). */
async function writeDebtFlag(
  m: EntityManager,
  current: CaseGarage,
  excludeFromDebt: boolean,
): Promise<void> {
  const write = buildErpFieldWrite({ excludeFromDebt }, current);
  await m.update(CaseGarage, { id: current.id }, {
    ...write.values,
    sourceSnapshot: write.sourceSnapshot,
    overrides: write.overrides,
  } as never);
}
