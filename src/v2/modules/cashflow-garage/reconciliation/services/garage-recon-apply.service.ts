import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { In, Not, type EntityManager } from 'typeorm';

import type { CreateCashflowVoucherGarageDto } from '../../dto/create-cashflow-voucher-garage.dto';
import { CashflowVoucherGarage } from '../../entities/cashflow-voucher-garage.entity';
import {
  GarageDebtsFlowService,
  type DebtFlowEmit,
} from '../../services/garage-debts-flow.service';
import { GarageVoucherManagementLinkService } from '../../services/garage-voucher-management-link.service';
import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  groupSignature,
  type GarageReconChange,
} from '../helpers/garage-recon-changes.helper';
import type { GarageReconDraft } from '../helpers/garage-recon-rows.helper';
import { GarageReconDataService } from './garage-recon-data.service';
import { GarageReconLinkApplyService } from './garage-recon-link-apply.service';

export interface GarageReconCaller {
  userId: string | null;
}

/** Không giới hạn chi nhánh: phiếu tạo ra lấy chi nhánh của PDV. */
const ANY_BRANCH = undefined;

/** Thay đổi đã lưu sau khi áp dụng. */
export type GarageReconAppliedChange = GarageReconChange & {
  applied?: boolean;
};

const batches = (manager: EntityManager) =>
  manager.getRepository(ReconciliationBatchGarage);

/** Áp một lô thì các lô chờ khác của cùng file xuất thành Đã bỏ (dữ liệu đã đổi, dễ tạo trùng). */
function discardSiblings(
  manager: EntityManager,
  batch: ReconciliationBatchGarage,
) {
  if (!batch.parentId) return Promise.resolve();
  return batches(manager).update(
    {
      kind: 'UPLOAD',
      status: 'PREVIEWED',
      parentId: batch.parentId,
      id: Not(batch.id),
    },
    { status: 'DISCARDED' },
  );
}

/** Nguồn ghi trên phiếu tạo từ file đối chiếu. */
export const RECONCILIATION_SOURCE = 'RECONCILIATION';

export function draftToDto(
  draft: GarageReconDraft,
  caseId: string,
): CreateCashflowVoucherGarageDto {
  return {
    voucherType: draft.voucherType,
    amount: draft.amount,
    transDate: draft.transDate,
    status: draft.status,
    caseId,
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
export const isApplicable = (c: GarageReconChange) =>
  (c.kind === 'CREATE' && !!c.draft) || c.kind === 'LINK_ADD';

/** Phiếu tạo từ lô vẫn đúng như lúc tạo (chưa ai sửa, chưa hủy) thì mới được hoàn tác. */
export function untouchedSinceApply(
  voucher: CashflowVoucherGarage | null,
  change: GarageReconChange,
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

/**
 * Áp và hoàn tác lô đối chiếu PDV trong MỘT transaction của luồng công nợ garage.
 * Tạo phiếu đi qua `recordVoucherWithin` (cùng luật, cùng phân bổ công nợ như tạo tay),
 * gắn dòng tiền hoặc hóa đơn qua `GarageReconLinkApplyService`, hoàn tác qua `changeVoucherStatusWithin`.
 * Gắn hóa đơn đổi cờ công nợ OJ thì dựng lại sổ nợ sau commit.
 */
@Injectable()
export class GarageReconApplyService {
  constructor(
    private readonly flow: GarageDebtsFlowService,
    private readonly links: GarageVoucherManagementLinkService,
    private readonly data: GarageReconDataService,
    private readonly linker: GarageReconLinkApplyService,
  ) {}

  async apply(batchId: string, changeIds: string[], caller: GarageReconCaller) {
    const refresh: (string | null)[] = [];
    const result = await this.flow.runFlowTransaction(async (manager, emit) => {
      const batch = await this.lockBatch(manager, batchId, 'PREVIEWED');
      const all = batch.changes as GarageReconChange[];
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
      await this.assertFresh(manager, selected);
      const created = await this.existingByRow(manager, batch.id);
      for (const change of selected) {
        if (change.kind === 'LINK_ADD') {
          const linked = await this.linker.apply(manager, emit, change);
          Object.assign(change, linked.change);
          refresh.push(linked.refreshCaseId);
          continue;
        }
        if (created.has(change.rowNumber ?? -1)) {
          change.voucherId = created.get(change.rowNumber ?? -1);
          continue;
        }
        change.voucherId = await this.create(
          manager,
          emit,
          caller,
          batch.id,
          change,
        );
      }
      const byId = new Map(selected.map((c) => [c.id, c]));
      await batches(manager).update(
        { id: batch.id },
        {
          status: 'APPLIED',
          appliedAt: new Date(),
          changes: all.map((c) => ({
            ...c,
            ...byId.get(c.id),
            applied: wanted.has(c.id),
            voucherId: byId.get(c.id)?.voucherId ?? c.voucherId ?? null,
          })) as never,
        },
      );
      await discardSiblings(manager, batch);
      return {
        batchId: batch.id,
        applied: selected.length,
        voucherIds: selected
          .filter((c) => c.kind === 'CREATE')
          .map((c) => c.voucherId as string),
      };
    });
    await this.linker.afterCommit(refresh);
    return result;
  }

  /** Bỏ lô upload chưa áp: không ghi gì, chỉ đổi trạng thái. */
  async discard(batchId: string) {
    return this.flow.runFlowTransaction(async (manager) => {
      const batch = await this.lockBatch(manager, batchId, 'PREVIEWED');
      await batches(manager).update({ id: batch.id }, { status: 'DISCARDED' });
      return { batchId: batch.id, status: 'DISCARDED' as const };
    });
  }

  /** Hủy các phiếu lô đã tạo nếu chưa bị sửa; phiếu đã sửa thì liệt kê để người dùng xử lý tay. */
  async revert(batchId: string, dryRun: boolean, caller: GarageReconCaller) {
    const refresh: (string | null)[] = [];
    const result = await this.flow.runFlowTransaction(async (manager, emit) => {
      const batch = await this.lockBatch(manager, batchId, 'APPLIED');
      const applied = (batch.changes as GarageReconAppliedChange[]).filter(
        (c) => c.applied && (c.kind === 'LINK_ADD' || c.voucherId),
      );
      const createdIds = applied
        .filter((c) => c.kind === 'CREATE')
        .map((c) => c.voucherId as string);
      const vouchers = createdIds.length
        ? await manager.getRepository(CashflowVoucherGarage).find({
            where: { id: In(createdIds) },
          })
        : [];
      const byId = new Map(vouchers.map((v) => [v.id, v]));
      const revertable: GarageReconAppliedChange[] = [];
      for (const c of applied) {
        const ok =
          c.kind === 'LINK_ADD'
            ? await this.linker.canRevert(manager, c)
            : untouchedSinceApply(byId.get(c.voucherId as string) ?? null, c);
        if (ok) revertable.push(c);
      }
      const skipped = applied.filter((c) => !revertable.includes(c));
      if (dryRun) return { batchId, revertable, skipped };
      if (!revertable.length) {
        throw new BadRequestException(
          'Mọi phiếu của lô đã bị sửa hoặc hủy, không còn gì để hoàn tác',
        );
      }
      // Gỡ liên kết trước, hủy phiếu sau (phiếu mới có thể đang gắn dòng tiền của chính lô).
      for (const change of revertable.filter((c) => c.kind === 'LINK_ADD')) {
        refresh.push(await this.linker.revert(manager, emit, change));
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
      const reverted = await batches(manager).save(
        batches(manager).create({
          kind: 'REVERT',
          status: 'APPLIED',
          parentId: batch.id,
          branchId: batch.branchId,
          dateFrom: batch.dateFrom,
          dateTo: batch.dateTo,
          caseIds: batch.caseIds,
          snapshot: {},
          changes: revertable,
          actorId: caller.userId,
          appliedAt: new Date(),
        }),
      );
      await batches(manager).update({ id: batch.id }, { status: 'REVERTED' });
      return { batchId: reverted.id, revertable, skipped };
    });
    await this.linker.afterCommit(refresh);
    return result;
  }

  private async create(
    manager: EntityManager,
    emit: DebtFlowEmit,
    caller: GarageReconCaller,
    batchId: string,
    change: GarageReconChange,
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

  /** PDV còn hiệu lực và phiếu của PDV không đổi so với lúc xem trước. */
  private async assertFresh(
    manager: EntityManager,
    selected: GarageReconChange[],
  ): Promise<void> {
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
    if (stale.length) {
      const codes = selected
        .filter((c) => stale.includes(c.groupId))
        .map((c) => c.caseCode);
      throw new ConflictException(
        `Phiếu thu chi của ${[...new Set(codes)].join(', ')} đã đổi sau khi xem trước, hãy upload lại`,
      );
    }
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

  private async lockBatch(
    manager: EntityManager,
    id: string,
    status: 'PREVIEWED' | 'APPLIED',
  ): Promise<ReconciliationBatchGarage> {
    const batch = await batches(manager).findOne({
      where: { id, kind: 'UPLOAD' },
      lock: { mode: 'pessimistic_write' },
    });
    if (!batch) throw new NotFoundException('Không tìm thấy lô đối chiếu');
    if (batch.status !== status) {
      throw new ConflictException(
        status === 'PREVIEWED'
          ? 'Lô này đã được áp dụng, hoàn tác hoặc bỏ'
          : 'Chỉ hoàn tác được lô đã áp dụng',
      );
    }
    return batch;
  }
}
