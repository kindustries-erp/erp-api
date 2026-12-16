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
import {
  CaseInvoiceLink,
  deleteCaseInvoiceLink,
  insertCaseInvoiceLinks,
  lockCaseInvoiceLink,
} from '../helpers/case-invoice-link.writer';
import { refreshCaseDebts } from '../ports/case-debts-refresher.port';
import { nextOjExcludeFromDebt } from '../rules/case-oj-debt.rules';
import { CaseCommandService } from './case-command.service';

export interface CaseLinkResult {
  created: CaseInvoiceLink[];
  skippedInvoiceIds: string[];
  /** Giá trị mới của cờ công nợ khi phiếu OJ đổi cờ; `null` là không đổi. */
  excludeFromDebt: boolean | null;
}

export interface CaseUnlinkResult {
  removed: CaseInvoiceLink;
  excludeFromDebt: boolean | null;
}

/**
 * Gắn, gỡ hóa đơn liên kết của phiếu đồng bộ KGara. Ghi bảng V2 `case_invoice_links_garage`; phiếu OJ đổi cờ
 * công nợ trong cùng transaction có khóa phiếu, rồi dựng lại sổ nợ sau khi commit.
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
    return this.run(branchId, caseId, async (m, current) => {
      const result = await insertCaseInvoiceLinks(m, caseId, dto.items);
      const excludeFromDebt = result.created.length
        ? await nextOjExcludeFromDebt(m, current)
        : null;
      return { ...result, excludeFromDebt };
    });
  }

  unlink(
    branchId: string | undefined,
    caseId: string,
    linkedId: string,
  ): Promise<CaseUnlinkResult> {
    return this.run(branchId, caseId, async (m, current) => {
      const removed = await lockCaseInvoiceLink(m, caseId, linkedId);
      if (!removed) {
        throw new NotFoundException(
          'Không tìm thấy liên kết hóa đơn của vụ việc.',
        );
      }
      await deleteCaseInvoiceLink(m, caseId, linkedId);
      return {
        removed,
        excludeFromDebt: await nextOjExcludeFromDebt(m, current),
      };
    });
  }

  private async run<T extends { excludeFromDebt: boolean | null }>(
    branchId: string | undefined,
    caseId: string,
    work: (m: EntityManager, current: CaseGarage) => Promise<T>,
  ): Promise<T> {
    const result = await this.dataSource.transaction(async (m) => {
      const current = await this.cases.findOwned(m, branchId, caseId, true);
      if (current.origin !== CaseOrigin.KGARA_SYNC) {
        throw new BadRequestException(
          'Phiếu nhập tay chưa hỗ trợ hóa đơn liên kết.',
        );
      }
      const out = await work(m, current);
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
