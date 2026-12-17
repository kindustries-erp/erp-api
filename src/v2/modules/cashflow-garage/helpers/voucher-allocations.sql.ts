import type { CashflowVoucherAllocationRow } from '../dto/cashflow-voucher-garage.types';

/** Phân bổ của một phiếu ($1 = voucher_id), kèm khoản nợ và mã phiếu DV. Thứ tự theo lúc ghi. */
export const VOUCHER_ALLOCATIONS_SQL = `
  SELECT a.id, a.debt_id, d.case_id, cg.case_code,
         COALESCE(d.license_plate, cg.license_plate) AS license_plate,
         d.direction, d.party_type, d.party_code, d.party_name,
         a.payer_type, a.amount, a.trans_date::text AS trans_date, a.reversed_at,
         a.reversal_of_id, a.origin, a.created_at
  FROM debt_allocations_garage a
  JOIN debts_garage d ON d.id = a.debt_id
  LEFT JOIN cases_garage cg ON cg.id = d.case_id
  WHERE a.voucher_id = $1
  ORDER BY a.created_at, a.id`;

export interface VoucherAllocationSqlRow {
  id: string;
  debt_id: string;
  case_id: string | null;
  case_code: string | null;
  license_plate: string | null;
  direction: 'RECEIVABLE' | 'PAYABLE';
  party_type: string;
  party_code: string;
  party_name: string | null;
  payer_type: string;
  amount: string | number;
  /** Đã ép `::text` trong SQL. */
  trans_date: string | Date | null;
  reversed_at: string | Date | null;
  reversal_of_id: string | null;
  origin: string;
  created_at: string | Date;
}

const iso = (v: string | Date | null): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

/**
 * Cột `date` được đọc dạng chữ (`::text`) trong SQL: driver pg đổi `date` thành Date lúc 00:00 giờ máy chủ,
 * `toISOString()` ở múi +07 sẽ lùi một ngày. Nhánh Date chỉ còn để phòng, lấy theo giờ địa phương.
 */
const day = (v: string | Date | null): string | null => {
  if (v == null) return null;
  if (!(v instanceof Date)) return String(v).slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
};

/** Dòng SQL → dòng API; tiền là number. */
export const toVoucherAllocationRow = (
  r: VoucherAllocationSqlRow,
): CashflowVoucherAllocationRow => ({
  id: r.id,
  debtId: r.debt_id,
  caseId: r.case_id,
  caseCode: r.case_code,
  licensePlate: r.license_plate,
  direction: r.direction,
  partyType: r.party_type,
  partyCode: r.party_code,
  partyName: r.party_name,
  payerType: r.payer_type,
  amount: Number(r.amount),
  transDate: day(r.trans_date),
  reversedAt: iso(r.reversed_at),
  reversalOfId: r.reversal_of_id,
  origin: r.origin,
  createdAt: iso(r.created_at) ?? '',
});
