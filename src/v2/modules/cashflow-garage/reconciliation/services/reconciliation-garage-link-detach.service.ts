import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { FlowCommandMeta } from '@/v2/core/flows/base';
import type { NetoffContext } from '@/v2/core/flows/netoff';
import { CaseLinkedInvoiceCommandService } from '@/v2/modules/cases-garage/services/case-linked-invoice-command.service';
import { DebtInvoicesCommandService } from '@/v2/modules/debt-invoices-garage/services/debt-invoices-command.service';

import { CashflowVoucherGarage } from '../../entities/cashflow-voucher-garage.entity';
import type { DebtFlowEmit } from '../../services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '../../services/garage-voucher-management-link.service';
import {
  detachesLink,
  type ReconciliationGarageChange,
} from '../helpers/reconciliation-garage-changes.helper';
import { WORK_UNLINKABLE_SQL } from '../helpers/reconciliation-garage-sources.sql';
import type { ReconciliationGarageLinkRefresh } from './reconciliation-garage-link-apply.service';
import { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';

const ANY_BRANCH = undefined;
const ANY_CALLER = { branchId: ANY_BRANCH, strictBranchId: undefined };

/** Phần cấn hóa đơn cũ sẽ lập lại khi hoàn tác. */
export function restoredLines({ previous }: ReconciliationGarageChange) {
  const amount = (previous?.allocations ?? []).reduce(
    (total, a) => total + a.amount,
    0,
  );
  return amount > 0 && previous?.invoiceId && previous.debtId
    ? [{ invoiceId: previous.invoiceId, debtId: previous.debtId, amount }]
    : [];
}

/** Gỡ liên kết cũ của LINK_CHANGE, LINK_REMOVE khi áp, và gắn lại đúng liên kết đó khi hoàn tác. */
@Injectable()
export class ReconciliationGarageLinkDetachService {
  constructor(
    private readonly managementLinks: GarageVoucherManagementLinkService,
    private readonly invoiceLinks: CaseLinkedInvoiceCommandService,
    private readonly debtInvoices: DebtInvoicesCommandService,
    private readonly sources: ReconciliationGarageSourcesService,
  ) {}

  /** Liên kết cũ vẫn như lúc xem trước. */
  async isCurrent(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ): Promise<boolean> {
    const { previous } = change;
    if (!previous) return false;
    if (change.target !== 'INVOICE') {
      const now = await this.managementOf(manager, change);
      return !!now && now === previous.managementId;
    }
    const use = await this.useOf(manager, change);
    const ids = (items?: { id: string }[]) =>
      (items ?? [])
        .map((a) => a.id)
        .sort()
        .join();
    return (
      !!use &&
      use.linkId === (previous.linkId ?? null) &&
      ids(use.allocations) === ids(previous.allocations)
    );
  }

  /** Gỡ liên kết cũ; ghi vào `change.previous` việc có gỡ luôn hóa đơn khỏi phiếu dịch vụ hay không. */
  async detach(
    context: NetoffContext,
    emit: DebtFlowEmit,
    change: ReconciliationGarageChange,
    meta: FlowCommandMeta,
  ): Promise<ReconciliationGarageLinkRefresh | null> {
    const { manager } = context;
    const previous = change.previous!;
    if (change.target !== 'INVOICE') {
      await this.managementLinks.unlinkWithin(
        manager,
        emit,
        ANY_BRANCH,
        change.voucherId as string,
      );
      return null;
    }
    const allocations = previous.allocations ?? [];
    if (allocations.length) {
      await this.debtInvoices.releaseWithin(
        context,
        ANY_CALLER,
        allocations.map((a) => a.id),
        meta,
      );
    }
    if (!previous.linkId) return null;
    // Hóa đơn còn cấn vào khoản khác của phiếu thì giữ liên kết với phiếu
    const [row] = (await manager.query(WORK_UNLINKABLE_SQL, [
      previous.linkId,
      change.groupId,
    ])) as { ok: boolean }[];
    if (!row?.ok) return null;
    const { removed, excludeFromDebt } =
      await this.invoiceLinks.unlinkInTransaction(
        manager,
        ANY_BRANCH,
        change.groupId,
        previous.linkId,
      );
    change.previous = { ...previous, unlinked: true };
    return { caseId: change.groupId, excludeFromDebt, removed };
  }

  /** Chỗ cũ chưa bị ai gắn lại thì mới hoàn tác được. */
  async canRestore(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ): Promise<boolean> {
    if (!detachesLink(change)) return true;
    if (change.target !== 'INVOICE') {
      // Phía mới của LINK_CHANGE đã kiểm ở `canRevert`; chỉ gỡ thì phiếu phải còn và đang trống
      return (
        change.kind === 'LINK_CHANGE' ||
        (await this.managementOf(manager, change)) === null
      );
    }
    const use = await this.useOf(manager, change);
    if (use?.allocations.length) return false;
    return !(change.previous?.unlinked && use?.linkId);
  }

  async restore(
    context: NetoffContext,
    emit: DebtFlowEmit,
    change: ReconciliationGarageChange,
    meta: FlowCommandMeta,
  ): Promise<ReconciliationGarageLinkRefresh | null> {
    const { manager } = context;
    const previous = change.previous!;
    if (change.target !== 'INVOICE') {
      await this.managementLinks.linkWithin(
        manager,
        emit,
        ANY_BRANCH,
        change.voucherId as string,
        previous.managementId as string,
      );
      return null;
    }
    const link = previous.unlinked
      ? await this.invoiceLinks.linkInTransaction(
          manager,
          ANY_BRANCH,
          change.groupId,
          [
            {
              invoiceId: previous.invoiceId as string,
              linkType: previous.linkType ?? 'OUT',
              note: previous.note ?? undefined,
            },
          ],
        )
      : null;
    const lines = restoredLines(change);
    if (lines.length) {
      await this.debtInvoices.allocateWithin(context, ANY_CALLER, lines, meta);
    }
    return link?.created.length
      ? { caseId: change.groupId, excludeFromDebt: link.excludeFromDebt }
      : null;
  }

  /** Dòng tiền phiếu đang gắn; `undefined` khi phiếu không còn. */
  private async managementOf(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ): Promise<string | null | undefined> {
    const voucher = await manager
      .getRepository(CashflowVoucherGarage)
      .findOne({ where: { id: change.voucherId as string } });
    if (!voucher || voucher.isDeleted || voucher.status === 'CANCELLED') {
      return undefined;
    }
    return voucher.cashflowManagementId ?? null;
  }

  private async useOf(
    manager: EntityManager,
    change: ReconciliationGarageChange,
  ) {
    const [use] = await this.sources.invoiceUses(
      [
        {
          caseId: change.groupId,
          invoiceId: change.previous?.invoiceId as string,
          debtId: change.previous?.debtId ?? null,
        },
      ],
      manager,
    );
    return use;
  }
}
