import type { EntityManager } from 'typeorm';

/** Một phiếu thu chi của xưởng (`cashflow_vouchers_garage`) chưa phân nhóm. */
export interface LegacyPeriodVoucher {
  voucherCode: string;
  transDate: string;
  type: string;
  paymentStatus: string | null;
  paymentContent: string;
  partnerName: string;
  licensePlate: string;
  soChungTu: string;
  paymentMethod: string;
  note: string;
  amount: number;
}

export interface LegacyVoucherScope {
  /** `YYYY-MM-DD`; thiếu thì không giới hạn. */
  from?: string;
  to?: string;
  /** Chi nhánh ERP; thiếu thì mọi chi nhánh. */
  branchId?: string;
}

/**
 * Chi nhánh ERP của phiếu: chi nhánh ghi trên phiếu, chưa có thì theo phiếu dịch vụ. Phiếu chưa biết chi
 * nhánh luôn được giữ.
 */
const SQL = `
  SELECT v.voucher_code, TO_CHAR(v.trans_date, 'YYYY-MM-DD') AS trans_date, v.voucher_type,
         v.status AS payment_status, v.payment_content, v.partner_name,
         COALESCE(NULLIF(v.license_plate, ''), k.license_plate, '') AS license_plate,
         COALESCE(k.case_code, '') AS so_chung_tu, v.payment_method, v.note, v.amount
    FROM cashflow_vouchers_garage v
    LEFT JOIN cases_garage k ON k.id = v.case_id
   WHERE v.is_deleted = false
     AND ($1::date IS NULL OR v.trans_date >= $1::date)
     AND ($2::date IS NULL OR v.trans_date <= $2::date)
     AND ($3::uuid IS NULL OR $3::uuid = ANY(v.branch_ids)
          OR COALESCE(v.branch_id, k.branch_id) IS NULL
          OR COALESCE(v.branch_id, k.branch_id) = $3::uuid)
   ORDER BY v.trans_date ASC, v.created_at ASC, v.id ASC`;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Phiếu thu chi xưởng V2 theo ngày phiếu trong kỳ (chỉ đọc). */
export async function loadLegacyPeriodVouchers(
  m: EntityManager,
  scope: LegacyVoucherScope,
): Promise<LegacyPeriodVoucher[]> {
  const day = (v?: string) => (v ? v.slice(0, 10) : null);
  const rows: Record<string, unknown>[] = await m.query(SQL, [
    day(scope.from),
    day(scope.to),
    scope.branchId ?? null,
  ]);
  return rows.map((r) => ({
    voucherCode: text(r.voucher_code),
    transDate: text(r.trans_date),
    type: text(r.voucher_type),
    paymentStatus:
      typeof r.payment_status === 'string' ? r.payment_status : null,
    paymentContent: text(r.payment_content),
    partnerName: text(r.partner_name),
    licensePlate: text(r.license_plate),
    soChungTu: text(r.so_chung_tu),
    paymentMethod: text(r.payment_method),
    note: text(r.note),
    amount: Number(r.amount) || 0,
  }));
}
