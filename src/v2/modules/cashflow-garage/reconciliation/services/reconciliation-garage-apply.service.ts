import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';

import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowIssue,
  issue,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';

import type { CreateCashflowVoucherGarageDto } from '../../dto/create-cashflow-voucher-garage.dto';
import { CashflowVoucherGarage } from '../../entities/cashflow-voucher-garage.entity';
import { lockGarageVoucherSeries } from '../../helpers/garage-voucher-code.helper';
import { lockVouchersAndCases } from '../../helpers/voucher-lock.helper';
import type {
  GarageFlowEvent,
  StatementNettingScope,
} from '../../ports/statement-netting.port';
import { GarageDebtsFlowEventsService } from '../../services/garage-debts-flow-events.service';
import {
  GarageDebtsFlowService,
  type DebtFlowEmit,
} from '../../services/garage-debts-flow.service';
import { StatementNettingGate } from '../../services/statement-netting.gate';
import { GarageVoucherManagementLinkService } from '../../services/garage-voucher-management-link.service';
import {
  detachesLink,
  groupSignature,
  isLinkChange,
  type ReconciliationGarageChange,
} from '../helpers/reconciliation-garage-changes.helper';
import type { ReconciliationGarageDraft } from '../helpers/reconciliation-garage-rows.helper';
import { ReconciliationGarageBatchService } from './reconciliation-garage-batch.service';
import { ReconciliationGarageDataService } from './reconciliation-garage-data.service';
import {
  ReconciliationGarageLinkApplyService,
  type ReconciliationGarageLinkRefresh,
} from './reconciliation-garage-link-apply.service';
import {
  ReconciliationGarageLinkDetachService,
  restoredLines,
} from './reconciliation-garage-link-detach.service';

export interface ReconciliationGarageCaller {
  userId: string | null;
}

/** Không giới hạn chi nhánh: phiếu tạo ra lấy chi nhánh của PDV. */
const ANY_BRANCH = undefined;

/** Mã lỗi khi phiếu của PDV đổi sau lúc xem trước (web nhận diện qua `issues`). */
export const RECONCILIATION_STALE_ISSUE = 'RECONCILIATION_STALE';

/** Route đối chiếu chưa nhận khóa idempotency; trạng thái lô chặn áp hoặc hoàn tác hai lần. */
const commandMeta = (
  caller: ReconciliationGarageCaller,
  dryRun = false,
): FlowCommandMeta => ({
  actorId: caller.userId,
  idempotencyKey: null,
  dryRun,
  note: null,
});

/** Thay đổi đã lưu sau khi áp dụng. */
export type ReconciliationGarageAppliedChange = ReconciliationGarageChange & {
  applied?: boolean;
};

/** Nguồn ghi trên phiếu tạo từ file đối chiếu. */
export const RECONCILIATION_SOURCE = 'RECONCILIATION';

export function draftToDto(
  draft: ReconciliationGarageDraft,
  caseId: string,
): CreateCashflowVoucherGarageDto {
  const { debtLine } = draft;
  // Hàng sheet Đối soát trả đúng khoản của hàng; phiếu không nêu khoản thì hệ thống tự chia.
  const target = debtLine
    ? {
        caseSplits: [
          {
            caseId,
            amount: draft.amount,
            debtLines: [
              {
                partyType: debtLine.partyType,
                partyKey: debtLine.partyKey,
                amount: draft.amount,
                acceptOver: debtLine.acceptOver,
              },
            ],
          },
        ],
      }
    : { caseId };
  return {
    voucherType: draft.voucherType,
    amount: draft.amount,
    transDate: draft.transDate,
    status: draft.status,
    ...target,
    paymentMethod: draft.paymentMethod,
    paymentContent: draft.paymentContent,
    partnerName: draft.partnerName ?? undefined,
    payerType:
      draft.voucherType === 'RECEIPT'
        ? (draft.payerType ?? undefined)
        : undefined,
    note: draft.note ?? undefined,
  } as CreateCashflowVoucherGarageDto;
}

/** Dòng áp dụng được: tạo phiếu có nháp, hoặc gắn chứng từ. MISMATCH/MISSING chỉ để xem. */
export const isApplicable = (c: ReconciliationGarageChange) =>
  (c.kind === 'CREATE' && !!c.draft) || isLinkChange(c);

/** Phiếu tạo từ lô vẫn đúng như lúc tạo (chưa ai sửa, chưa hủy) thì mới được hoàn tác. */
export function untouchedSinceApply(
  voucher: CashflowVoucherGarage | null,
  change: ReconciliationGarageChange,
): boolean {
  const d = change.draft;
  if (!voucher || !d || voucher.isDeleted) return false;
  return (
    voucher.status === d.status &&
    Math.abs(Number(voucher.amount) - d.amount) < 0.005 &&
    voucher.transDate === d.transDate &&
    voucher.caseId === change.groupId &&
    (voucher.paymentContent ?? '') === d.paymentContent
  );
}

/** Phiếu, phiếu dịch vụ, dòng tiền của các thay đổi: phần sao kê cấn hóa đơn được tính lại một lần cho cả lô. */
const nettingScope = (
  changes: ReconciliationGarageChange[],
): StatementNettingScope => ({
  voucherIds: changes.map((c) => c.voucherId),
  caseIds: changes.map((c) => c.groupId),
  lineIds: changes.flatMap((c) => [c.managementId, c.previous?.managementId]),
  debtIds: changes.flatMap((c) => [
    c.debtId,
    c.previous?.debtId,
    c.draft?.debtLine?.debtId,
  ]),
});

/**
 * Áp và hoàn tác lô đối chiếu PDV trong MỘT transaction của luồng công nợ garage; mọi lệnh trả `FlowResult`.
 * Phiếu của PDV đổi sau khi xem trước thì lệnh bị chặn với `issues` mã `RECONCILIATION_STALE`.
 * Tạo phiếu đi qua `recordVoucherWithin` (cùng luật, cùng phân bổ công nợ như tạo tay),
 * gắn dòng tiền hoặc hóa đơn qua `ReconciliationGarageLinkApplyService`, hoàn tác qua `changeVoucherStatusWithin`.
 * Gắn hóa đơn đổi cờ công nợ OJ thì dựng lại sổ nợ sau commit.
 */
@Injectable()
export class ReconciliationGarageApplyService extends AbstractFlow<GarageFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly netting: StatementNettingGate,
    private readonly flow: GarageDebtsFlowService,
    private readonly links: GarageVoucherManagementLinkService,
    private readonly data: ReconciliationGarageDataService,
    private readonly linker: ReconciliationGarageLinkApplyService,
    private readonly detacher: ReconciliationGarageLinkDetachService,
    private readonly lifecycle: ReconciliationGarageBatchService,
  ) {
    super();
  }

  async apply(
    batchId: string,
    changeIds: string[],
    caller: ReconciliationGarageCaller,
  ) {
    const refresh: (ReconciliationGarageLinkRefresh | null)[] = [];
    const command = {
      operation: 'reconciliation-garage.apply',
      meta: commandMeta(caller),
      payload: { batchId, changeIds },
    };
    const result = await this.run(command, async (context) => {
      const { manager, emit } = context;
      const batch = await this.lifecycle.lock(manager, batchId, 'PREVIEWED');
      const all = batch.changes as ReconciliationGarageChange[];
      const wanted = new Set(changeIds);
      const selected = all.filter((c) => wanted.has(c.id));
      if (!selected.length || selected.length !== wanted.size) {
        throw new BadRequestException('Danh sách thay đổi không hợp lệ');
      }
      if (selected.some((c) => !isApplicable(c))) {
        throw new BadRequestException(
          'Chỉ áp dụng được dòng tạo phiếu hoặc gắn chứng từ; dòng lệch chỉ để xem',
        );
      }
      const stale = await this.staleIssues(manager, selected);
      if (stale.length) {
        context.issues.push(...stale);
        return { data: { batchId: batch.id, applied: 0, voucherIds: [] } };
      }
      // Khóa đủ dãy số trước khi đụng công nợ: tạo xen kẽ phiếu thu, phiếu chi có thể khóa chéo với lệnh khác
      await lockGarageVoucherSeries(
        manager,
        selected.flatMap((c) => (c.draft ? [c.draft.voucherType] : [])),
      );
      await lockVouchersAndCases(
        manager,
        selected.map((c) => (isLinkChange(c) ? c.voucherId : null)),
        selected.map((c) => c.groupId),
      );
      const created = await this.existingByRow(manager, batch.id);
      await this.netting.around(
        context,
        command.meta,
        {
          ...nettingScope(selected),
          plannedInvoices: selected.flatMap((c) =>
            c.debtId && c.invoiceId && c.invoiceAmount
              ? [
                  {
                    debtId: c.debtId,
                    invoiceId: c.invoiceId,
                    amount: c.invoiceAmount,
                  },
                ]
              : [],
          ),
        },
        async () => {
          // Gỡ hết liên kết cũ trước: chứng từ vừa nhả có thể được hàng khác dùng ngay
          for (const change of selected.filter(detachesLink)) {
            refresh.push(
              await this.detacher.detach(context, emit, change, {
                ...command.meta,
                idempotencyKey: `recon:${batch.id}:${change.id}:old`,
              }),
            );
          }
          for (const change of selected) {
            if (isLinkChange(change)) {
              // Sổ cấn hóa đơn bắt buộc có khóa: lấy theo lô và dòng, mỗi dòng chỉ cấn một lần
              const linked = await this.linker.apply(context, emit, change, {
                ...command.meta,
                idempotencyKey: `recon:${batch.id}:${change.id}`,
              });
              Object.assign(change, linked.change);
              refresh.push(linked.refresh);
              continue;
            }
            change.voucherId =
              created.get(change.rowNumber ?? -1) ??
              (await this.create(manager, emit, caller, batch.id, change));
          }
        },
      );
      const byId = new Map(selected.map((c) => [c.id, c]));
      await this.lifecycle.markApplied(manager, batch, all, wanted, (c) => ({
        ...byId.get(c.id),
        voucherId: byId.get(c.id)?.voucherId ?? c.voucherId ?? null,
      }));
      await this.lifecycle.clearAppliedDraft(manager, batch, selected);
      await this.lifecycle.discardSiblings(manager, batch);
      return {
        data: {
          batchId: batch.id,
          applied: selected.length,
          voucherIds: selected
            .filter((c) => c.kind === 'CREATE')
            .map((c) => c.voucherId as string),
        },
      };
    });
    await this.linker.afterCommit(refresh);
    return result;
  }

  /** Bỏ lô upload chưa áp: không ghi gì, chỉ đổi trạng thái. */
  discard(batchId: string, caller: ReconciliationGarageCaller) {
    const command = {
      operation: 'reconciliation-garage.discard',
      meta: commandMeta(caller),
      payload: { batchId },
    };
    return this.run(command, async ({ manager }) => {
      const batch = await this.lifecycle.discard(manager, batchId);
      return { data: { batchId: batch.id, status: 'DISCARDED' as const } };
    });
  }

  /** Hủy các phiếu lô đã tạo nếu chưa bị sửa; phiếu đã sửa thì liệt kê để người dùng xử lý tay. */
  async revert(
    batchId: string,
    dryRun: boolean,
    caller: ReconciliationGarageCaller,
  ) {
    const refresh: (ReconciliationGarageLinkRefresh | null)[] = [];
    const command = {
      operation: 'reconciliation-garage.revert',
      meta: commandMeta(caller, dryRun),
      payload: { batchId },
    };
    const result = await this.run(command, async (context) => {
      const { manager, emit } = context;
      const batch = await this.lifecycle.lock(manager, batchId, 'APPLIED');
      const applied = (
        batch.changes as ReconciliationGarageAppliedChange[]
      ).filter((c) => c.applied && (isLinkChange(c) || c.voucherId));
      const createdIds = applied
        .filter((c) => c.kind === 'CREATE')
        .map((c) => c.voucherId as string);
      const vouchers = createdIds.length
        ? await manager.getRepository(CashflowVoucherGarage).find({
            where: { id: In(createdIds) },
          })
        : [];
      const byId = new Map(vouchers.map((v) => [v.id, v]));
      const revertable: ReconciliationGarageAppliedChange[] = [];
      for (const c of applied) {
        const ok = isLinkChange(c)
          ? (await this.linker.canRevert(manager, c)) &&
            (await this.detacher.canRestore(manager, c))
          : untouchedSinceApply(byId.get(c.voucherId as string) ?? null, c);
        if (ok) revertable.push(c);
      }
      const skipped = applied.filter((c) => !revertable.includes(c));
      if (dryRun) return { data: { batchId, revertable, skipped } };
      if (!revertable.length) {
        throw new BadRequestException(
          'Mọi phiếu của lô đã bị sửa hoặc hủy, không còn gì để hoàn tác',
        );
      }
      await lockVouchersAndCases(
        manager,
        revertable.map((c) => c.voucherId),
        revertable.map((c) => c.groupId),
      );
      // Gỡ liên kết trước, hủy phiếu sau (phiếu mới có thể đang gắn dòng tiền của chính lô).
      const undo = async () => {
        // Ngược thứ tự áp: một hóa đơn cấn nhiều khoản thì gỡ liên kết với phiếu sau cùng.
        const linkChanges = revertable.filter(isLinkChange).reverse();
        for (const change of linkChanges) {
          refresh.push(
            await this.linker.revert(context, emit, change, command.meta),
          );
        }
        for (const change of revertable.filter((c) => c.kind === 'CREATE')) {
          await this.flow.changeVoucherStatusWithin(
            manager,
            emit,
            ANY_BRANCH,
            change.voucherId as string,
            'CANCELLED',
            caller.userId,
          );
        }
        // Gắn lại chứng từ cũ sau cùng: lúc này phiếu và hóa đơn của lô đã nhả hết tiền
        for (const change of linkChanges.filter(detachesLink)) {
          refresh.push(
            await this.detacher.restore(context, emit, change, {
              ...command.meta,
              idempotencyKey: `recon:${batch.id}:${change.id}:back`,
            }),
          );
        }
      };
      const scope = {
        ...nettingScope(revertable),
        plannedInvoices: revertable.flatMap((c) => restoredLines(c)),
      };
      await this.netting.around(context, command.meta, scope, undo);
      const reverted = await this.lifecycle.createRevert(
        manager,
        batch,
        revertable,
        caller.userId,
        {
          channel: batch.channel,
          branchId: batch.branchId,
          dateFrom: batch.dateFrom,
          dateTo: batch.dateTo,
          caseIds: batch.caseIds,
        },
      );
      await this.lifecycle.markReverted(manager, batch);
      return { data: { batchId: reverted.id, revertable, skipped } };
    });
    await this.linker.afterCommit(refresh);
    return result;
  }

  private async create(
    manager: EntityManager,
    emit: DebtFlowEmit,
    caller: ReconciliationGarageCaller,
    batchId: string,
    change: ReconciliationGarageChange,
  ): Promise<string> {
    const row = await this.flow.recordVoucherWithin(
      manager,
      emit,
      ANY_BRANCH,
      draftToDto(change.draft!, change.groupId),
      caller.userId,
      {
        source: RECONCILIATION_SOURCE,
        extraData: { reconBatchId: batchId, reconRow: change.rowNumber },
      },
    );
    if (change.managementId) {
      await this.links.linkWithin(
        manager,
        emit,
        ANY_BRANCH,
        row.id,
        change.managementId,
      );
    }
    return row.id;
  }

  /** PDV hủy/xóa hoặc phiếu của PDV đổi so với lúc xem trước: mỗi PDV một lỗi. */
  private async staleIssues(
    manager: EntityManager,
    selected: ReconciliationGarageChange[],
  ): Promise<FlowIssue[]> {
    const caseIds = [...new Set(selected.map((c) => c.groupId))];
    const current = await this.data.current(caseIds, manager);
    const states = await this.data.caseStates(caseIds, manager);
    const stale = caseIds.filter((id) => {
      const state = states.get(id);
      const sample = selected.find((c) => c.groupId === id)!;
      return (
        !state ||
        state.isDeleted ||
        state.status === 'CANCELLED' ||
        groupSignature(current, id) !== sample.groupSignature
      );
    });
    // Hóa đơn không nằm trong dấu của phiếu thu chi nên kiểm riêng từng liên kết sắp gỡ
    for (const c of selected.filter(detachesLink)) {
      if (stale.includes(c.groupId)) continue;
      if (!(await this.detacher.isCurrent(manager, c))) stale.push(c.groupId);
    }
    return stale.map((id) => {
      const code = selected.find((c) => c.groupId === id)?.caseCode ?? null;
      return issue(
        RECONCILIATION_STALE_ISSUE,
        `Thu chi hoặc chứng từ của ${code ?? id} đã đổi sau khi xem trước, hãy làm mới số liệu`,
        { ref: { type: 'CASE_GARAGE', id, code } },
      );
    });
  }

  /** Phiếu đã tạo từ lô này (khóa idempotency theo lô + dòng). */
  private async existingByRow(
    manager: EntityManager,
    batchId: string,
  ): Promise<Map<number, string>> {
    const rows = (await manager.query(
      `SELECT id, (extra_data->>'reconRow')::int AS row
         FROM cashflow_vouchers_garage
        WHERE extra_data->>'reconBatchId' = $1 AND is_deleted = false`,
      [batchId],
    )) as { id: string; row: number }[];
    return new Map(rows.map((r) => [Number(r.row), r.id]));
  }
}
