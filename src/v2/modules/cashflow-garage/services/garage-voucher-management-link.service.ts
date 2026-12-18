import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { AbstractFlow, internalFlowMeta } from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';

import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { toCashflowVoucherRow } from '../helpers/cashflow-voucher-garage.mapper';
import { CashflowVoucherGarageCommandService } from '../services/cashflow-voucher-garage-command.service';
import { GarageVoucherCaseSplitService } from '../services/garage-voucher-case-split.service';
import { LOCK_MANAGEMENT_FOR_GARAGE_SQL } from '../helpers/garage-management-link.sql';
import {
  GARAGE_DEBTS_FLOW_EVENTS,
  GarageDebtsFlowEventsService,
} from './garage-debts-flow-events.service';

/** Dòng tiền V2 đã khóa, kèm tổng tiền các phiếu garage khác đang gắn. */
export interface ManagementRowForGarage {
  id: string;
  voucher_code: string;
  source_type: 'BANK' | 'CASH';
  voucher_type: 'RECEIPT' | 'PAYMENT';
  amount: number;
  branch_id: string | null;
  branch_ids: string[];
  used_by_others: number;
}

/** Lệch tối đa khi so tổng phiếu gắn với số tiền dòng tiền (VND). */
const AMOUNT_EPSILON = 0.5;

/** Id dòng tiền V2 phiếu đang gắn (sao kê NH hoặc sổ quỹ). */
export function linkedManagementId(v: CashflowVoucherGarage): string | null {
  return v.cashflowManagementId ?? null;
}

/** Kiểm điều kiện gắn phiếu garage vào dòng tiền; ném lỗi nghiệp vụ nếu không hợp lệ. */
export function assertGarageManagementLink(
  voucher: CashflowVoucherGarage,
  row: ManagementRowForGarage,
  branchId: string | undefined,
): void {
  if (voucher.status === 'CANCELLED') {
    throw new BadRequestException('Phiếu đã hủy không gắn dòng tiền được');
  }
  const scoped = [row.branch_id, ...row.branch_ids].filter(Boolean);
  if (branchId && scoped.length && !scoped.includes(branchId)) {
    throw new NotFoundException('Không tìm thấy dòng tiền trong chi nhánh');
  }
  if (voucher.voucherType !== row.voucher_type) {
    throw new BadRequestException(
      voucher.voucherType === 'RECEIPT'
        ? 'Phiếu thu chỉ gắn được dòng tiền thu'
        : 'Phiếu chi chỉ gắn được dòng tiền chi',
    );
  }
  const current = linkedManagementId(voucher);
  if (current && current !== row.id) {
    throw new ConflictException(
      'Phiếu đã gắn dòng tiền khác, hãy gỡ liên kết trước',
    );
  }
  const total = Number(row.used_by_others) + Number(voucher.amount);
  if (total > Number(row.amount) + AMOUNT_EPSILON) {
    throw new BadRequestException(
      `Tổng các phiếu gắn vào ${row.voucher_code} vượt số tiền dòng tiền (${total} > ${row.amount})`,
    );
  }
}

/**
 * Gắn / gỡ phiếu thu chi garage ↔ dòng tiền V2 (sao kê NH hoặc sổ quỹ), thay script gắn sao kê
 * (KINDU-3516/3522). Một transaction: khóa phiếu rồi khóa dòng tiền, ghi `cashflow_management_id`.
 * Không đổi số tiền, không đổi phân bổ nợ,
 * không cấn trừ hóa đơn.
 */
@Injectable()
export class GarageVoucherManagementLinkService extends AbstractFlow<DebtFlowEvent> {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    protected readonly idempotency: FlowIdempotencyStore,
    private readonly vouchers: CashflowVoucherGarageCommandService,
    private readonly caseSplits: GarageVoucherCaseSplitService,
  ) {
    super();
  }

  link(
    branchId: string | undefined,
    voucherId: string,
    managementVoucherId: string,
  ): Promise<CashflowVoucherGarageRow> {
    return this.inTransaction('garage-voucher.link', (manager, emit) =>
      this.linkWithin(manager, emit, branchId, voucherId, managementVoucherId),
    );
  }

  /** Thân của `link` trong transaction có sẵn (vd. áp dụng file đối chiếu). */
  async linkWithin(
    manager: EntityManager,
    emit: (event: DebtFlowEvent) => void,
    branchId: string | undefined,
    voucherId: string,
    managementVoucherId: string,
  ): Promise<CashflowVoucherGarageRow> {
    const voucher = (await this.vouchers.lock(
      manager,
      voucherId,
      branchId,
    )) as CashflowVoucherGarage;
    const [row] = (await manager.query(LOCK_MANAGEMENT_FOR_GARAGE_SQL, [
      managementVoucherId,
      voucherId,
    ])) as ManagementRowForGarage[];
    if (!row) throw new NotFoundException('Không tìm thấy dòng tiền');
    // Đã gắn đúng dòng này: trả luôn (kể cả dữ liệu cũ đang gắn vượt số tiền dòng tiền).
    if (voucher.cashflowManagementId === row.id) {
      return toCashflowVoucherRow(voucher);
    }
    assertGarageManagementLink(voucher, row, branchId);
    voucher.cashflowManagementId = row.id;
    return this.saveAndNotify(manager, emit, voucher);
  }

  unlink(
    branchId: string | undefined,
    voucherId: string,
  ): Promise<CashflowVoucherGarageRow> {
    return this.inTransaction('garage-voucher.unlink', (manager, emit) =>
      this.unlinkWithin(manager, emit, branchId, voucherId),
    );
  }

  /** Thân của `unlink` trong transaction có sẵn (vd. hoàn tác lô đối chiếu). */
  async unlinkWithin(
    manager: EntityManager,
    emit: (event: DebtFlowEvent) => void,
    branchId: string | undefined,
    voucherId: string,
  ): Promise<CashflowVoucherGarageRow> {
    const voucher = (await this.vouchers.lock(
      manager,
      voucherId,
      branchId,
    )) as CashflowVoucherGarage;
    if (!linkedManagementId(voucher)) {
      throw new NotFoundException('Phiếu chưa gắn dòng tiền');
    }
    voucher.cashflowManagementId = null;
    return this.saveAndNotify(manager, emit, voucher);
  }

  private async inTransaction<T>(
    operation: string,
    work: (
      manager: EntityManager,
      emit: (event: DebtFlowEvent) => void,
    ) => Promise<T>,
  ): Promise<T> {
    const result = await this.run(
      { operation, meta: internalFlowMeta(null), payload: null },
      async ({ manager, emit }) => ({ data: await work(manager, emit) }),
    );
    return result.data;
  }

  private async saveAndNotify(
    manager: EntityManager,
    emit: (event: DebtFlowEvent) => void,
    voucher: CashflowVoucherGarage,
  ): Promise<CashflowVoucherGarageRow> {
    const saved = await manager
      .getRepository(CashflowVoucherGarage)
      .save(voucher);
    const caseIds = await this.caseSplits.caseIdsOf(manager, saved);
    emit({
      type: GARAGE_DEBTS_FLOW_EVENTS.voucherChanged,
      documentType: 'CASHFLOW_VOUCHER_GARAGE',
      documentId: saved.id,
      payload: { caseIds: caseIds.filter(Boolean) },
    });
    return toCashflowVoucherRow(saved);
  }
}
