import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { FlowCommandMeta } from '@/v2/core/flows/base';
import type { NetoffContext } from '@/v2/core/flows/netoff';
import { CaseInvoiceLinkGarage } from '@/v2/modules/cases-garage/entities/case-invoice-link-garage.entity';
import type { CaseInvoiceLink } from '@/v2/modules/cases-garage/helpers/case-invoice-link.writer';
import { CaseLinkedInvoiceCommandService } from '@/v2/modules/cases-garage/services/case-linked-invoice-command.service';
import { DebtInvoicesCommandService } from '@/v2/modules/debt-invoices-garage/services/debt-invoices-command.service';

import { CashflowVoucherGarage } from '../../entities/cashflow-voucher-garage.entity';
import type { DebtFlowEmit } from '../../services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '../../services/garage-voucher-management-link.service';
import {
  attachesLink,
  type ReconciliationGarageChange,
} from '../helpers/reconciliation-garage-changes.helper';
import {
  WORK_ACTIVE_ALLOCATIONS_SQL,
  WORK_UNLINKABLE_SQL,
} from '../helpers/reconciliation-garage-sources.sql';

/** Không giới hạn chi nhánh (garage: chi nhánh chỉ là thông tin). */
const ANY_BRANCH = undefined;
const ANY_CALLER = { branchId: ANY_BRANCH, strictBranchId: undefined };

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
 * Áp và hoàn tác phần gắn mới (LINK_ADD, LINK_CHANGE) của lô đối chiếu PDV trong transaction của lô. Phần gỡ liên kết
 * cũ nằm ở `ReconciliationGarageLinkDetachService`.
 * MANAGEMENT: gắn phiếu có sẵn vào dòng tiền V2 qua `GarageVoucherManagementLinkService`.
 * INVOICE: gắn hóa đơn vào PDV qua `CaseLinkedInvoiceCommandService`; sau commit gọi `afterCommit`.
 * INVOICE có `debtId` (sheet Đối soát): cấn hóa đơn vào đúng khoản nợ qua `DebtInvoicesCommandService`.
 */
@Injectable()
export class ReconciliationGarageLinkApplyService {
  constructor(
    private readonly managementLinks: GarageVoucherManagementLinkService,
    private readonly invoiceLinks: CaseLinkedInvoiceCommandService,
    private readonly debtInvoices: DebtInvoicesCommandService,
  ) {}

  /** Gắn chứng từ mới; trả thay đổi kèm thông tin để hoàn tác. */
  async apply(
    context: NetoffContext,
    emit: DebtFlowEmit,
    change: ReconciliationGarageChange,
    meta: FlowCommandMeta,
  ): Promise<ReconciliationGarageLinkApplied> {
    const { manager } = context;
    if (!attachesLink(change)) return { change, refresh: null };
    if (change.debtId) return this.allocate(context, change, meta);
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

  /** Cấn hóa đơn vào khoản nợ của hạng mục; hóa đơn chưa gắn với phiếu thì gắn luôn. */
  private async allocate(
    context: NetoffContext,
    change: ReconciliationGarageChange,
    meta: FlowCommandMeta,
  ): Promise<ReconciliationGarageLinkApplied> {
    const { outcome, linked } = await this.debtInvoices.allocateWithin(
      context,
      ANY_CALLER,
      [
        {
          invoiceId: change.invoiceId as string,
          debtId: change.debtId as string,
          amount: change.invoiceAmount as number,
        },
      ],
      meta,
    );
    const link = linked.get(change.groupId);
    return {
      change: {
        ...change,
        allocationIds: outcome.data.created.map((c) => c.id),
        linkId: link?.created[0]?.id ?? null,
      },
      refresh: link?.created.length
        ? { caseId: change.groupId, excludeFromDebt: link.excludeFromDebt }
        : null,
    };
  }

  /** Liên kết lô đã tạo còn nguyên (chưa ai gỡ hay đổi) thì mới hoàn tác. */
  async canRevert(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ): Promise<boolean> {
    if (!attachesLink(change)) return true;
    if (change.debtId) {
      const ids = change.allocationIds ?? [];
      const [row] = (await manager.query(WORK_ACTIVE_ALLOCATIONS_SQL, [
        ids,
      ])) as { n: number }[];
      return ids.length > 0 && row.n === ids.length;
    }
    if (change.target === 'INVOICE') {
      // Đổi sang hóa đơn phiếu vốn đã gắn: không có gì của lô ở phía mới, chỉ còn gắn lại hóa đơn cũ
      if (!change.linkId) return change.kind === 'LINK_CHANGE';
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

  /** Gỡ chứng từ lô đã gắn; trả phần cần làm mới sau commit (hoặc null). */
  async revert(
    context: NetoffContext,
    emit: DebtFlowEmit,
    change: ReconciliationGarageChange,
    meta: FlowCommandMeta,
  ): Promise<ReconciliationGarageLinkRefresh | null> {
    const { manager } = context;
    if (!attachesLink(change)) return null;
    if (change.debtId) {
      await this.debtInvoices.releaseWithin(
        context,
        ANY_CALLER,
        change.allocationIds ?? [],
        meta,
      );
      if (!(await this.canUnlink(manager, change))) return null;
    }
    if (change.target === 'INVOICE') {
      if (!change.linkId) return null;
      const result = await this.invoiceLinks.unlinkInTransaction(
        manager,
        ANY_BRANCH,
        change.groupId,
        change.linkId,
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

  /** Lô đã tạo liên kết, liên kết còn đó và hóa đơn không còn cấn vào khoản nào khác của phiếu. */
  private async canUnlink(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ): Promise<boolean> {
    if (!change.linkId) return false;
    const [row] = (await manager.query(WORK_UNLINKABLE_SQL, [
      change.linkId,
      change.groupId,
    ])) as { ok: boolean }[];
    return row.ok;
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
