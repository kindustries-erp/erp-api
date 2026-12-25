import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, EntityManager } from 'typeorm';
import type { CreateCaseLinkedInvoicesDto } from '../dto/case-linked-invoice.dto';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { buildErpFieldWrite } from '../helpers/case-erp-field.helper';
import {
  CaseInvoiceLink,
  type CaseInvoiceLinkInput,
  deleteCaseInvoiceLink,
  insertCaseInvoiceLinks,
  lockCaseInvoiceLink,
} from '../helpers/case-invoice-link.writer';
import { notifyCaseStockChanged } from '../helpers/case-stock-issue.notify';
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
 * Gắn, gỡ hóa đơn liên kết của phiếu dịch vụ (đồng bộ KGara hoặc tạo ở V2). Ghi bảng V2 `case_invoice_links_garage`;
 * phiếu OJ đổi cờ công nợ trong cùng transaction có khóa phiếu, rồi dựng lại sổ nợ sau khi commit.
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

  async link(
    branchId: string | undefined,
    caseId: string,
    dto: CreateCaseLinkedInvoicesDto,
  ): Promise<CaseLinkResult> {
    const result = await this.dataSource.transaction((m) =>
      this.linkInTransaction(m, branchId, caseId, dto.items),
    );
    await this.afterCommit(caseId, result);
    return result;
  }

  async unlink(
    branchId: string | undefined,
    caseId: string,
    linkedId: string,
  ): Promise<CaseUnlinkResult> {
    const result = await this.dataSource.transaction((m) =>
      this.unlinkInTransaction(m, branchId, caseId, linkedId),
    );
    await this.afterCommit(caseId, result);
    return result;
  }

  /** Thân của `link` trong transaction có sẵn (vd. áp dụng file đối chiếu). Người gọi phải gọi `afterCommit`. */
  linkInTransaction(
    m: EntityManager,
    branchId: string | undefined,
    caseId: string,
    items: CaseInvoiceLinkInput[],
  ): Promise<CaseLinkResult> {
    return this.run(m, branchId, caseId, async (current) => {
      const result = await insertCaseInvoiceLinks(m, caseId, items);
      const excludeFromDebt = result.created.length
        ? await nextOjExcludeFromDebt(m, current)
        : null;
      return { ...result, excludeFromDebt };
    });
  }

  /** Thân của `unlink` trong transaction có sẵn (vd. hoàn tác lô đối chiếu). Người gọi phải gọi `afterCommit`. */
  unlinkInTransaction(
    m: EntityManager,
    branchId: string | undefined,
    caseId: string,
    linkedId: string,
  ): Promise<CaseUnlinkResult> {
    return this.run(m, branchId, caseId, async (current) => {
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

  /**
   * Sau commit: cờ công nợ OJ đổi thì dựng lại sổ nợ của phiếu. Có hay không hóa đơn bán ra quyết định
   * tài khoản con của bút toán giá vốn, nên bút toán kho của phiếu cũng được dựng lại.
   */
  async afterCommit(
    caseId: string,
    result: { excludeFromDebt: boolean | null; removed?: CaseInvoiceLink },
  ): Promise<void> {
    if (result.excludeFromDebt !== null) {
      await refreshCaseDebts(this.moduleRef, this.logger, caseId);
    }
    await notifyCaseStockChanged(
      this.moduleRef,
      caseId,
      null,
      result.removed ? [result.removed.invoiceId] : [],
    );
  }

  private async run<T extends { excludeFromDebt: boolean | null }>(
    m: EntityManager,
    branchId: string | undefined,
    caseId: string,
    work: (current: CaseGarage) => Promise<T>,
  ): Promise<T> {
    const current = await this.cases.findOwned(m, branchId, caseId, true);
    const out = await work(current);
    if (out.excludeFromDebt !== null) {
      await writeDebtFlag(m, current, out.excludeFromDebt);
    }
    return out;
  }
}

/**
 * Cờ công nợ là field ERP. Phiếu đồng bộ: ghi cột, snapshot theo giá trị mới, bỏ dấu sửa đè (như cấu hình).
 * Phiếu tạo ở V2: không có snapshot nên ghi thẳng cột.
 */
async function writeDebtFlag(
  m: EntityManager,
  current: CaseGarage,
  excludeFromDebt: boolean,
): Promise<void> {
  if (current.origin !== CaseOrigin.KGARA_SYNC) {
    await m.update(CaseGarage, { id: current.id }, {
      excludeFromDebt,
    } as never);
    return;
  }
  const write = buildErpFieldWrite({ excludeFromDebt }, current);
  await m.update(CaseGarage, { id: current.id }, {
    ...write.values,
    sourceSnapshot: write.sourceSnapshot,
    overrides: write.overrides,
  } as never);
}
