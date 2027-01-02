import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AbstractFlow, issue } from '@/v2/core/flows/base';
import {
  MAX_NETOFF_BATCH_LINES,
  type NetoffContext,
  type NetoffFlowEvent,
} from '@/v2/core/flows/netoff';
import { reconLinkKey } from '@/v2/core/engines/reconciliation';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CashflowManagementCommandService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-management-command.service';

import {
  currentValueOf,
  toLabelPatches,
  toNetoffCommand,
} from '../helpers/reconciliation-finance-changes.helper';
import { garageLockMessage } from '../helpers/reconciliation-finance-web-draft.rules';
import type { ReconStoredChange } from '../helpers/reconciliation-finance.types';
import { NetoffAfterCommitService } from './netoff-after-commit.service';
import { NetoffFlowCommandService } from './netoff-flow-command.service';
import { ReconciliationFinanceBatchService } from './reconciliation-finance-batch.service';
import { ReconciliationFinanceDataService } from './reconciliation-finance-data.service';

export interface ReconWriteCaller {
  userId: string | null;
  branchId: string | undefined;
}

interface WritePlan {
  changes: ReconStoredChange[];
  /** Giá trị cần đặt cho mỗi thay đổi. */
  target: (change: ReconStoredChange) => string | null;
  batchId: string;
  key: string;
  note: string;
}

/** Mã lỗi khi dòng tiền đổi sau lúc xem trước (web nhận diện qua `issues`). */
export const RECONCILIATION_STALE_ISSUE = 'RECONCILIATION_STALE';
/** Cặp do phiếu dịch vụ garage tạo: sửa ở đây sẽ làm phiếu đó lệch. */
export const RECONCILIATION_GARAGE_ISSUE = 'RECONCILIATION_GARAGE_LOCKED';

const pairKey = (c: ReconStoredChange) =>
  c.linkId ? reconLinkKey(c.entityId, c.linkId) : '';

const entityIds = (changes: ReconStoredChange[]) => [
  ...new Set(changes.map((c) => c.entityId)),
];

/** Route đối chiếu chưa nhận khóa; trạng thái của lô chặn áp hoặc hoàn tác hai lần. */
const commandMeta = (caller: ReconWriteCaller, dryRun = false) => ({
  actorId: caller.userId,
  idempotencyKey: null,
  dryRun,
  note: null,
});

/**
 * Áp và hoàn tác lô đối chiếu trong một transaction: được hết hoặc không gì cả.
 * Cấn trừ đi qua lõi netoff, nhãn đi qua lệnh sửa dòng tiền; không có đường ghi riêng.
 */
@Injectable()
export class ReconciliationFinanceApplyService extends AbstractFlow<NetoffFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: NetoffAfterCommitService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly data: ReconciliationFinanceDataService,
    private readonly flow: NetoffFlowCommandService,
    private readonly vouchers: CashflowManagementCommandService,
    private readonly bus: FlowEventBus,
    private readonly lifecycle: ReconciliationFinanceBatchService,
  ) {
    super();
  }

  async apply(batchId: string, changeIds: string[], caller: ReconWriteCaller) {
    const touched: string[] = [];
    const command = {
      operation: 'reconciliation.apply',
      meta: commandMeta(caller),
      payload: { batchId, changeIds },
    };
    const result = await this.run(command, async (context) => {
      const { manager } = context;
      const batch = await this.lifecycle.lock(manager, batchId, 'PREVIEWED');
      const all = batch.changes as ReconStoredChange[];
      const wanted = new Set(changeIds);
      const selected = all.filter((c) => wanted.has(c.id));
      if (!selected.length || selected.length !== wanted.size) {
        throw new BadRequestException('Danh sách thay đổi không hợp lệ');
      }
      const { current } = await this.data.current(entityIds(selected), manager);
      const garage = await this.data.garagePairs(entityIds(selected), manager);
      const locked = selected.filter((c) => garage.has(pairKey(c)));
      if (locked.length) {
        context.issues.push(
          ...locked.map((c) =>
            issue(
              RECONCILIATION_GARAGE_ISSUE,
              garageLockMessage(garage.get(pairKey(c))!.caseCode),
              {
                ref: { type: 'CASHFLOW', id: c.entityId, code: c.entityCode },
                rowNumber: c.rowNumber,
              },
            ),
          ),
        );
        return { data: { batchId: batch.id, applied: 0 } };
      }
      const stale = selected.filter(
        (c) => currentValueOf(c, current) !== c.current,
      );
      if (stale.length) {
        context.issues.push(
          ...stale.map((c) =>
            issue(
              RECONCILIATION_STALE_ISSUE,
              `${c.entityCode} đã đổi sau khi xem trước, hãy lấy số liệu mới rồi kiểm tra lại`,
              {
                ref: { type: 'CASHFLOW', id: c.entityId, code: c.entityCode },
                rowNumber: c.rowNumber,
              },
            ),
          ),
        );
        return { data: { batchId: batch.id, applied: 0 } };
      }
      await this.write(context, caller, {
        changes: selected,
        target: (c) => c.after,
        batchId: batch.id,
        key: `batch:${batch.id}`,
        note: 'Đối soát sao kê và hóa đơn',
      });
      await this.lifecycle.markApplied(manager, batch, all, wanted);
      await this.lifecycle.clearAppliedDraft(manager, batch, wanted);
      await this.lifecycle.discardSiblings(manager, batch);
      touched.push(...entityIds(selected));
      return { data: { batchId: batch.id, applied: selected.length } };
    });
    await this.publishChanged(touched, caller);
    return result;
  }

  /** Bỏ lô upload chưa áp: không ghi số liệu, chỉ đổi trạng thái. */
  discard(batchId: string, caller: ReconWriteCaller) {
    const command = {
      operation: 'reconciliation.discard',
      meta: commandMeta(caller),
      payload: { batchId },
    };
    return this.run(command, async ({ manager }) => {
      const batch = await this.lifecycle.discard(manager, batchId);
      return { data: { batchId: batch.id, status: 'DISCARDED' as const } };
    });
  }

  /** Chỉ trả lại mục mà hệ thống còn đúng giá trị lô đã ghi; mục đã bị sửa sau đó, hoặc đã thuộc phiếu garage, thì liệt kê. */
  async revert(batchId: string, dryRun: boolean, caller: ReconWriteCaller) {
    const touched: string[] = [];
    const command = {
      operation: 'reconciliation.revert',
      meta: commandMeta(caller, dryRun),
      payload: { batchId },
    };
    const result = await this.run(command, async (context) => {
      const { manager } = context;
      const batch = await this.lifecycle.lock(manager, batchId, 'APPLIED');
      const applied = (
        batch.changes as (ReconStoredChange & { applied?: boolean })[]
      ).filter((c) => c.applied);
      const { current } = await this.data.current(entityIds(applied), manager);
      const garage = await this.data.garagePairs(entityIds(applied), manager);
      const same = (c: ReconStoredChange) =>
        !garage.has(pairKey(c)) &&
        currentValueOf(c, current) ===
          (c.kind === 'FIELD' ? c.after : Number(c.after).toFixed(2));
      const revertable = applied.filter(same);
      const skipped = applied.filter((c) => !same(c));
      if (dryRun) return { data: { batchId, revertable, skipped } };
      if (!revertable.length) {
        throw new BadRequestException(
          'Mọi mục của lô đã bị sửa sau đó, không còn gì để hoàn tác',
        );
      }
      const reverted = await this.lifecycle.createRevert(
        manager,
        batch,
        revertable.map((c) => ({
          ...c,
          before: c.after,
          after: c.current,
          beforeLabel: c.afterLabel,
          afterLabel: c.currentLabel,
        })),
        caller.userId,
        {
          channel: batch.channel,
          branchId: batch.branchId,
          sourceType: batch.sourceType,
          accountId: batch.accountId,
          dateFrom: batch.dateFrom,
          dateTo: batch.dateTo,
        },
      );
      await this.write(context, caller, {
        changes: revertable,
        target: (c) => c.current,
        batchId: reverted.id,
        key: `revert:${batch.id}`,
        note: 'Hoàn tác đối soát',
      });
      await this.lifecycle.markReverted(manager, batch);
      touched.push(...entityIds(revertable));
      return { data: { batchId: reverted.id, revertable, skipped } };
    });
    await this.publishChanged(touched, caller);
    return result;
  }

  /** Gọi sau commit: hạch toán dựng lại bút toán của các dòng tiền vừa đổi. */
  private publishChanged(
    ids: string[],
    caller: ReconWriteCaller,
  ): Promise<void> {
    return this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids,
        actorId: caller.userId,
      },
    ]);
  }

  private async write(
    context: NetoffContext,
    caller: ReconWriteCaller,
    plan: WritePlan,
  ): Promise<void> {
    const { manager } = context;
    const { pairs } = await this.data.current(entityIds(plan.changes), manager);
    const command = toNetoffCommand(plan.changes, pairs, (c) =>
      Number(plan.target(c as ReconStoredChange)),
    );
    if (command.lines.length || command.reversalIds.length) {
      await this.flow.applyWithin(
        context,
        command,
        { actorId: caller.userId, idempotencyKey: plan.key, note: plan.note },
        { batchId: plan.batchId, maxLines: MAX_NETOFF_BATCH_LINES },
      );
    }
    const patches = toLabelPatches(plan.changes, (c) =>
      plan.target(c as ReconStoredChange),
    );
    for (const [id, patch] of patches) {
      await this.vouchers.updateWithin(manager, id, patch, caller.branchId);
    }
  }
}
