import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';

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
 * gắn dòng tiền qua `linkWithin`, hoàn tác qua `changeVoucherStatusWithin`.
 */
@Injectable()
export class GarageReconApplyService {
  constructor(
    private readonly flow: GarageDebtsFlowService,
    private readonly links: GarageVoucherManagementLinkService,
    private readonly data: GarageReconDataService,
  ) {}

  apply(batchId: string, changeIds: string[], caller: GarageReconCaller) {
    return this.flow.runFlowTransaction(async (manager, emit) => {
      const batch = await this.lockBatch(manager, batchId, 'PREVIEWED');
      const all = batch.changes as GarageReconChange[];
      const wanted = new Set(changeIds);
      const selected = all.filter((c) => wanted.has(c.id));
      if (!selected.length || selected.length !== wanted.size) {
        throw new BadRequestException('Danh sách thay đổi không hợp lệ');
      }
      if (selected.some((c) => c.kind !== 'CREATE' || !c.draft)) {
        throw new BadRequestException(
          'Chỉ áp dụng được dòng tạo phiếu; dòng lệch chỉ để xem',
        );
      }
      await this.assertFresh(manager, selected);
      const created = await this.existingByRow(manager, batch.id);
      for (const change of selected) {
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
            applied: wanted.has(c.id),
            voucherId: byId.get(c.id)?.voucherId ?? null,
          })) as never,
        },
      );
      return {
        batchId: batch.id,
        applied: selected.length,
        voucherIds: selected.map((c) => c.voucherId as string),
      };
    });
  }

  /** Hủy các phiếu lô đã tạo nếu chưa bị sửa; phiếu đã sửa thì liệt kê để người dùng xử lý tay. */
  revert(batchId: string, dryRun: boolean, caller: GarageReconCaller) {
    return this.flow.runFlowTransaction(async (manager, emit) => {
      const batch = await this.lockBatch(manager, batchId, 'APPLIED');
      const applied = (batch.changes as GarageReconAppliedChange[]).filter(
        (c) => c.applied && c.voucherId,
      );
      const vouchers = applied.length
        ? await manager.getRepository(CashflowVoucherGarage).find({
            where: { id: In(applied.map((c) => c.voucherId as string)) },
          })
        : [];
      const byId = new Map(vouchers.map((v) => [v.id, v]));
      const revertable = applied.filter((c) =>
        untouchedSinceApply(byId.get(c.voucherId as string) ?? null, c),
      );
      const skipped = applied.filter((c) => !revertable.includes(c));
      if (dryRun) return { batchId, revertable, skipped };
      if (!revertable.length) {
        throw new BadRequestException(
          'Mọi phiếu của lô đã bị sửa hoặc hủy, không còn gì để hoàn tác',
        );
      }
      for (const change of revertable) {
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
          ? 'Lô này đã được áp dụng hoặc hoàn tác'
          : 'Chỉ hoàn tác được lô đã áp dụng',
      );
    }
    return batch;
  }
}
