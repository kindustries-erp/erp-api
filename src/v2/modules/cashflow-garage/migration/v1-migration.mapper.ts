import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import type { OperatingExpenseGarage } from '../../operating-expenses-garage/entities/operating-expense-garage.entity';
import {
  OpexRecurrenceType,
  OpexSource,
} from '../../operating-expenses-garage/entities/operating-expense-garage.enums';
import { resolveCostGroup } from '../../operating-expenses-garage/rules/cost-group.rules';
import { periodStartOf } from '../../operating-expenses-garage/rules/recurrence.rules';
import type { V1OpexRow, V1VoucherRow } from './v1-migration.source';

/** Chi nhánh mặc định khi phiếu V1 không gắn vụ việc (V1 không có cột chi nhánh). */
export interface MigrationDefaults {
  branchId: string | null;
  branchExternalId: string | null;
}

const money = (value: unknown): string => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
};

/**
 * Bên trả của phiếu thu: theo settlement V1 (là số V1 đã trừ nợ); phiếu chưa có settlement (dự thu, hủy)
 * thì theo nội dung "BH thanh toán". Phiếu chi luôn KH (giá trị mặc định của cột).
 */
export function v1PayerType(row: V1VoucherRow): 'KH' | 'BH' {
  if (row.voucher_type !== 'RECEIPT') return 'KH';
  if (row.settlement_payer_type) {
    return row.settlement_payer_type === 'BH' ? 'BH' : 'KH';
  }
  return /BH thanh toán/i.test(row.payment_content ?? '') ? 'BH' : 'KH';
}

/**
 * Phiếu V2 từ phiếu V1, giữ nguyên id, mã, ngày tạo. Hàm thuần.
 * - Trạng thái trống của V1 (phiếu thu cũ) là đã thu: `PAID`.
 * - Sao kê: id giao dịch ngân hàng V1 trùng id `cashflow_vouchers_management`, gắn thẳng.
 * - Nguồn `LEGACY` ("Từ V1"); không chia nhiều vụ việc (V1 mỗi phiếu tối đa một vụ việc).
 */
export function toV2Voucher(
  row: V1VoucherRow,
  defaults: MigrationDefaults,
): Partial<CashflowVoucherGarage> {
  const branchId = row.case_branch_id ?? defaults.branchId;
  return {
    id: row.id,
    voucherCode: row.voucher_code,
    voucherType: row.voucher_type,
    status: (row.payment_status ?? 'PAID') as CashflowVoucherGarage['status'],
    transDate: row.trans_date,
    amount: money(row.amount),
    caseId: row.case_id,
    licensePlate: row.license_plate,
    paymentMethod: row.payment_method,
    paymentContent: row.payment_content,
    partnerName: row.partner_name,
    payerType: v1PayerType(row),
    note: row.note,
    source: 'LEGACY',
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDeleted: false,
    isAutoExpected: !!row.is_auto_expected,
    isAutoCommission: !!row.is_auto_commission,
    pnlPeriodYear: row.pnl_period_year,
    pnlPeriodMonth: row.pnl_period_month,
    pnlCommissionType: row.pnl_commission_type,
    pnlCommissionAnchorId: row.pnl_commission_anchor_id,
    qrCompanyAccountId: row.qr_company_account_id,
    qrBankBin: row.qr_bank_bin,
    qrBankCode: row.qr_bank_code,
    qrAccountNumber: row.qr_account_number,
    qrAccountName: row.qr_account_name,
    qrTransferContent: row.qr_transfer_content,
    cashflowManagementId: row.bank_transaction_id,
    branchExternalId: row.case_branch_external_id ?? defaults.branchExternalId,
    branchId,
    branchIds: branchId ? [branchId] : [],
  };
}

/** Chi phí V2 từ chi phí V1 nhập tay, giữ nguyên id (mốc lặp trỏ id cùng bảng). Hàm thuần. */
export function toV2Opex(
  row: V1OpexRow,
  branchIds: string[],
): Partial<OperatingExpenseGarage> {
  const year = Number(row.period_year);
  const month = Number(row.period_month);
  return {
    id: row.id,
    periodYear: year,
    periodMonth: month,
    periodStart: periodStartOf({ year, month }),
    categoryKey: row.category_key,
    categoryName: row.category_name,
    costGroup: resolveCostGroup(row.category_key),
    amount: money(row.amount),
    ojAmount: money(row.oj_amount ?? 0),
    note: row.note,
    recurrenceType: (row.recurrence_type as OpexRecurrenceType) ?? null,
    recurrenceUntilYear: row.recurrence_until_year,
    recurrenceUntilMonth: row.recurrence_until_month,
    recurrenceAnchorId: row.recurrence_anchor_id,
    source: OpexSource.KGARA_V1,
    sourceCashflowVoucherId: null,
    branchIds: [...branchIds],
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDeleted: false,
  };
}
