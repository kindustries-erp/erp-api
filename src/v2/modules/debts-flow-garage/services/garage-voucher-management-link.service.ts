import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import {
  AbstractDebtFlowService,
  type DebtFlowEvent,
} from '@/v2/core/debts-core';

import type { CashflowVoucherGarageRow } from '../../cashflow-vouchers-garage/dto/cashflow-voucher-garage.types';
import { CashflowVoucherGarage } from '../../cashflow-vouchers-garage/entities/cashflow-voucher-garage.entity';
import { toCashflowVoucherRow } from '../../cashflow-vouchers-garage/helpers/cashflow-voucher-garage.mapper';
import { CashflowVoucherGarageCommandService } from '../../cashflow-vouchers-garage/services/cashflow-voucher-garage-command.service';
import { GarageVoucherCaseSplitService } from '../../cashflow-vouchers-garage/services/garage-voucher-case-split.service';
import { LOCK_MANAGEMENT_FOR_GARAGE_SQL } from '../helpers/garage-management-link.sql';
import { LegacyKgaraMirrorService } from '../legacy/legacy-kgara-mirror.service';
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

/** Id dòng tiền phiếu đang gắn (cột v2 mới, hoặc cột V1 cũ của sao kê/sổ quỹ). */
export function linkedManagementId(v: CashflowVoucherGarage): string | null {
  return (
    v.cashflowManagementId ??
    v.erpBankTransactionId ??
    v.erpCashVoucherId ??
    null
  );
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
 * (KINDU-3516/3522). Một transaction: khóa phiếu rồi khóa dòng tiền, ghi `cashflow_management_id`
 * và cột V1 tương ứng (`erp_bank_transaction_id` / `erp_cash_voucher_id`), mirror sang
 * `kgara_cashflow_vouchers` + settlement (kênh ON_SYSTEM). Không đổi số tiền, không đổi phân bổ nợ,
 * không cấn trừ hóa đơn.
 */
@Injectable()
export class GarageVoucherManagementLinkService extends AbstractDebtFlowService {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: GarageDebtsFlowEventsService,
    private readonly vouchers: CashflowVoucherGarageCommandService,
    private readonly mirror: LegacyKgaraMirrorService,
    private readonly caseSplits: GarageVoucherCaseSplitService,
  ) {
    super();
  }

  link(
    branchId: string | undefined,
    voucherId: string,
    managementVoucherId: string,
    actorId: string | null,
  ): Promise<CashflowVoucherGarageRow> {
    return this.runInTransaction(async (manager, emit) => {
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
      voucher.erpBankTransactionId = row.source_type === 'BANK' ? row.id : null;
      voucher.erpCashVoucherId = row.source_type === 'CASH' ? row.id : null;
      return this.saveAndMirror(manager, emit, voucher, actorId);
    });
  }

  unlink(
    branchId: string | undefined,
    voucherId: string,
    actorId: string | null,
  ): Promise<CashflowVoucherGarageRow> {
    return this.runInTransaction(async (manager, emit) => {
      const voucher = (await this.vouchers.lock(
        manager,
        voucherId,
        branchId,
      )) as CashflowVoucherGarage;
      if (!linkedManagementId(voucher)) {
        throw new NotFoundException('Phiếu chưa gắn dòng tiền');
      }
      voucher.cashflowManagementId = null;
      voucher.erpBankTransactionId = null;
      voucher.erpCashVoucherId = null;
      return this.saveAndMirror(manager, emit, voucher, actorId);
    });
  }

  private async saveAndMirror(
    manager: EntityManager,
    emit: (event: DebtFlowEvent) => void,
    voucher: CashflowVoucherGarage,
    actorId: string | null,
  ): Promise<CashflowVoucherGarageRow> {
    const saved = await manager
      .getRepository(CashflowVoucherGarage)
      .save(voucher);
    await this.mirror.mirrorVoucher(manager, saved, { actorId });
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
