import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  MAX_NETOFF_BATCH_LINES,
  type NetoffEmit,
} from '@/v2/core/netoff-flow-core';
import { CashflowManagementCommandService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-management-command.service';
import { CashflowPartnerJournalService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-partner-journal.service';

import { ReconciliationBatch } from '../entities/reconciliation-batch.entity';
import {
  currentValueOf,
  toLabelPatches,
  toNetoffCommand,
} from '../helpers/reconciliation-changes.helper';
import type { ReconStoredChange } from '../helpers/reconciliation.types';
import { NetoffFlowCommandService } from './netoff-flow-command.service';
import { ReconciliationDataService } from './reconciliation-data.service';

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
  /** Nhận id dòng tiền bị đổi đối tượng, để làm mới bút toán sau commit. */
  repartnered: string[];
}

const entityIds = (changes: ReconStoredChange[]) => [
  ...new Set(changes.map((c) => c.entityId)),
];

/**
 * Áp và hoàn tác lô đối chiếu trong một transaction: được hết hoặc không gì cả.
 * Cấn trừ đi qua lõi netoff, nhãn đi qua lệnh sửa dòng tiền; không có đường ghi riêng.
 */
@Injectable()
export class ReconciliationApplyService {
  constructor(
    private readonly data: ReconciliationDataService,
    private readonly flow: NetoffFlowCommandService,
    private readonly vouchers: CashflowManagementCommandService,
    private readonly journals: CashflowPartnerJournalService,
  ) {}

  async apply(batchId: string, changeIds: string[], caller: ReconWriteCaller) {
    const repartnered: string[] = [];
    const result = await this.flow.runInTransaction(async (manager, emit) => {
      const batch = await this.lockBatch(manager, batchId, 'PREVIEWED');
      const all = batch.changes as ReconStoredChange[];
      const wanted = new Set(changeIds);
      const selected = all.filter((c) => wanted.has(c.id));
      if (!selected.length || selected.length !== wanted.size) {
        throw new BadRequestException('Danh sách thay đổi không hợp lệ');
      }
      await this.flow.refreshWithin(manager, entityIds(selected));
      const { current } = await this.data.current(entityIds(selected), manager);
      const stale = selected.filter(
        (c) => currentValueOf(c, current) !== c.current,
      );
      if (stale.length) {
        throw new ConflictException(
          `Số liệu đã đổi sau khi xem trước (${entityIds(stale).length} dòng tiền), hãy upload lại`,
        );
      }
      await this.write(manager, emit, caller, {
        changes: selected,
        target: (c) => c.after,
        batchId: batch.id,
        key: `batch:${batch.id}`,
        note: 'Áp file đối chiếu',
        repartnered,
      });
      await manager.update(ReconciliationBatch, batch.id, {
        status: 'APPLIED',
        appliedAt: new Date(),
        changes: all.map((c) => ({ ...c, applied: wanted.has(c.id) })) as never,
      });
      return { batchId: batch.id, applied: selected.length };
    });
    await this.journals.refresh(repartnered);
    return result;
  }

  /** Chỉ trả lại mục mà hệ thống còn đúng giá trị lô đã ghi; mục đã bị sửa sau đó thì liệt kê. */
  async revert(batchId: string, dryRun: boolean, caller: ReconWriteCaller) {
    const repartnered: string[] = [];
    const result = await this.flow.runInTransaction(async (manager, emit) => {
      const batch = await this.lockBatch(manager, batchId, 'APPLIED');
      const applied = (
        batch.changes as (ReconStoredChange & { applied?: boolean })[]
      ).filter((c) => c.applied);
      await this.flow.refreshWithin(manager, entityIds(applied));
      const { current } = await this.data.current(entityIds(applied), manager);
      const same = (c: ReconStoredChange) =>
        currentValueOf(c, current) ===
        (c.kind === 'FIELD' ? c.after : Number(c.after).toFixed(2));
      const revertable = applied.filter(same);
      const skipped = applied.filter((c) => !same(c));
      if (dryRun) return { batchId, revertable, skipped };
      if (!revertable.length) {
        throw new BadRequestException(
          'Mọi mục của lô đã bị sửa sau đó, không còn gì để hoàn tác',
        );
      }
      const reverted = await manager.save(
        manager.create(ReconciliationBatch, {
          kind: 'REVERT',
          status: 'APPLIED',
          parentId: batch.id,
          sourceType: batch.sourceType,
          accountId: batch.accountId,
          dateFrom: batch.dateFrom,
          dateTo: batch.dateTo,
          snapshot: {},
          changes: revertable.map((c) => ({
            ...c,
            before: c.after,
            after: c.current,
            beforeLabel: c.afterLabel,
            afterLabel: c.currentLabel,
          })),
          actorId: caller.userId,
          appliedAt: new Date(),
        }),
      );
      await this.write(manager, emit, caller, {
        changes: revertable,
        target: (c) => c.current,
        batchId: reverted.id,
        key: `revert:${batch.id}`,
        note: 'Hoàn tác file đối chiếu',
        repartnered,
      });
      await manager.update(ReconciliationBatch, batch.id, {
        status: 'REVERTED',
      });
      return { batchId: reverted.id, revertable, skipped };
    });
    await this.journals.refresh(repartnered);
    return result;
  }

  private async write(
    manager: EntityManager,
    emit: NetoffEmit,
    caller: ReconWriteCaller,
    plan: WritePlan,
  ): Promise<void> {
    const { pairs } = await this.data.current(entityIds(plan.changes), manager);
    const command = toNetoffCommand(plan.changes, pairs, (c) =>
      Number(plan.target(c as ReconStoredChange)),
    );
    if (command.lines.length || command.reversalIds.length) {
      await this.flow.executeWithin(manager, emit, command, {
        actorId: caller.userId,
        idempotencyKey: plan.key,
        note: plan.note,
        reason: plan.note,
        batchId: plan.batchId,
        maxLines: MAX_NETOFF_BATCH_LINES,
      });
    }
    const patches = toLabelPatches(plan.changes, (c) =>
      plan.target(c as ReconStoredChange),
    );
    for (const [id, patch] of patches) {
      await this.vouchers.updateWithin(manager, id, patch, caller.branchId);
      if (patch.partnerId !== undefined) plan.repartnered.push(id);
    }
  }

  private async lockBatch(
    manager: EntityManager,
    id: string,
    status: 'PREVIEWED' | 'APPLIED',
  ): Promise<ReconciliationBatch> {
    const batch = await manager.findOne(ReconciliationBatch, {
      where: { id, kind: 'UPLOAD' },
      lock: { mode: 'pessimistic_write' },
    });
    if (!batch) throw new NotFoundException('Không tìm thấy lô đối chiếu');
    if (batch.status !== status) {
      throw new ConflictException(
        status === 'PREVIEWED'
          ? 'Lô này đã được áp dụng hoặc hoàn tác'
          : 'Chỉ hoàn tác được lô đã áp dụng',
      );
    }
    return batch;
  }
}
