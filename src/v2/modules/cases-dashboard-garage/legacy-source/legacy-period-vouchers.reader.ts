import type { EntityManager } from 'typeorm';

/** Một phiếu thu chi V1 (`kgara_cashflow_vouchers`) chưa phân nhóm. */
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
 * Chi nhánh ERP lấy qua `cases_garage.branch_id` của phiếu dịch vụ. Phiếu không gắn phiếu dịch vụ, hoặc
 * phiếu dịch vụ chưa có chi nhánh, luôn được giữ (như V1).
 */
const SQL = `
  SELECT v.voucher_code, TO_CHAR(v.trans_date, 'YYYY-MM-DD') AS trans_date, v.voucher_type,
         v.payment_status, v.payment_content, v.partner_name,
         COALESCE(NULLIF(v.license_plate, ''), k.bien_so_xe, '') AS license_plate,
         COALESCE(k.so_chung_tu, '') AS so_chung_tu, v.payment_method, v.note, v.amount
    FROM kgara_cashflow_vouchers v
    LEFT JOIN kgara_cases k ON k.id = v.case_id
   WHERE ($1::date IS NULL OR v.trans_date >= $1::date)
     AND ($2::date IS NULL OR v.trans_date <= $2::date)
     AND ($3::uuid IS NULL OR NOT EXISTS (
           SELECT 1 FROM cases_garage cg
            WHERE cg.id = v.case_id AND cg.branch_id IS NOT NULL AND cg.branch_id <> $3::uuid))
   ORDER BY v.trans_date ASC, v.created_at ASC, v.id ASC`;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * Phiếu thu chi xưởng V1 theo ngày phiếu trong kỳ. Cổng tạm, chỉ đọc (anh chốt 2026-12-01): bảng V2
 * `cashflow_vouchers_garage` chưa được nạp bù đủ phiếu V1; chuyển sang bảng V2 khi đã nạp bù.
 */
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
