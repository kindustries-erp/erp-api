import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { CaseInvoiceLinkGarage } from '@/v2/modules/cases-garage/entities/case-invoice-link-garage.entity';
import type { CaseInvoiceLink } from '@/v2/modules/cases-garage/helpers/case-invoice-link.writer';
import { CaseLinkedInvoiceCommandService } from '@/v2/modules/cases-garage/services/case-linked-invoice-command.service';

import { CashflowVoucherGarage } from '../../entities/cashflow-voucher-garage.entity';
import type { DebtFlowEmit } from '../../services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '../../services/garage-voucher-management-link.service';
import type { ReconciliationGarageChange } from '../helpers/reconciliation-garage-changes.helper';

/** Không giới hạn chi nhánh (garage: chi nhánh chỉ là thông tin). */
const ANY_BRANCH = undefined;

/** PDV vừa đổi liên kết hóa đơn, cần làm mới sau commit. */
export interface ReconciliationGarageLinkRefresh {
  caseId: string;
  /** Cờ công nợ OJ mới; null là không đổi, khỏi dựng lại sổ nợ. */
  excludeFromDebt: boolean | null;
  /** Liên kết vừa gỡ: bút toán của hóa đơn đó cũng phải làm mới. */
  removed?: CaseInvoiceLink;
}

export interface ReconciliationGarageLinkApplied {
  change: ReconciliationGarageChange;
  /** null là liên kết hóa đơn của PDV không đổi. */
  refresh: ReconciliationGarageLinkRefresh | null;
}

/**
 * Áp và hoàn tác LINK_ADD của lô đối chiếu PDV trong transaction của lô.
 * MANAGEMENT: gắn phiếu có sẵn vào dòng tiền V2 qua `GarageVoucherManagementLinkService`.
 * INVOICE: gắn hóa đơn vào PDV qua `CaseLinkedInvoiceCommandService`; sau commit gọi `afterCommit`.
 */
@Injectable()
export class ReconciliationGarageLinkApplyService {
  constructor(
    private readonly managementLinks: GarageVoucherManagementLinkService,
    private readonly invoiceLinks: CaseLinkedInvoiceCommandService,
  ) {}

  /** Áp một LINK_ADD; trả thay đổi kèm thông tin để hoàn tác. */
  async apply(
    manager: EntityManager,
    emit: DebtFlowEmit,
    change: ReconciliationGarageChange,
  ): Promise<ReconciliationGarageLinkApplied> {
    if (change.target === 'INVOICE') {
      const result = await this.invoiceLinks.linkInTransaction(
        manager,
        ANY_BRANCH,
        change.groupId,
        [
          {
            invoiceId: change.invoiceId as string,
            linkType: change.linkType ?? 'OUT',
            note: change.invoiceNote ?? undefined,
          },
        ],
      );
      // Đã có người gắn trước (giữa xem trước và áp dụng): không có gì để hoàn tác.
      return {
        change: { ...change, linkId: result.created[0]?.id ?? null },
        refresh: result.created.length
          ? { caseId: change.groupId, excludeFromDebt: result.excludeFromDebt }
          : null,
      };
    }
    await this.managementLinks.linkWithin(
      manager,
      emit,
      ANY_BRANCH,
      change.voucherId as string,
      change.managementId as string,
    );
    return { change, refresh: null };
  }

  /** Liên kết lô đã tạo còn nguyên (chưa ai gỡ hay đổi) thì mới hoàn tác. */
  async canRevert(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ): Promise<boolean> {
    if (change.target === 'INVOICE') {
      if (!change.linkId) return false;
      return manager
        .getRepository(CaseInvoiceLinkGarage)
        .exists({ where: { id: change.linkId, caseId: change.groupId } });
    }
    if (!change.voucherId || !change.managementId) return false;
    const voucher = await manager
      .getRepository(CashflowVoucherGarage)
      .findOne({ where: { id: change.voucherId } });
    return (
      !!voucher &&
      !voucher.isDeleted &&
      voucher.cashflowManagementId === change.managementId
    );
  }

  /** Hoàn tác một LINK_ADD; trả phần cần làm mới sau commit (hoặc null). */
  async revert(
    manager: EntityManager,
    emit: DebtFlowEmit,
    change: ReconciliationGarageChange,
  ): Promise<ReconciliationGarageLinkRefresh | null> {
    if (change.target === 'INVOICE') {
      const result = await this.invoiceLinks.unlinkInTransaction(
        manager,
        ANY_BRANCH,
        change.groupId,
        change.linkId as string,
      );
      return {
        caseId: change.groupId,
        excludeFromDebt: result.excludeFromDebt,
        removed: result.removed,
      };
    }
    await this.managementLinks.unlinkWithin(
      manager,
      emit,
      ANY_BRANCH,
      change.voucherId as string,
    );
    return null;
  }

  /** Sau commit: làm mới sổ nợ (khi cờ OJ đổi) và bút toán của từng PDV đổi liên kết hóa đơn. */
  async afterCommit(
    items: (ReconciliationGarageLinkRefresh | null)[],
  ): Promise<void> {
    for (const item of items) {
      if (!item) continue;
      const { caseId, ...result } = item;
      await this.invoiceLinks.afterCommit(caseId, result);
    }
  }
}
