import type { EntityManager } from 'typeorm';
import { dateOf, shiftMonth } from '@/v2/core/engines/payroll';
import type { PaymentLine, PayMatch, PayVoucher } from '../payroll.types';

type Db = Pick<EntityManager, 'query'>;

/** Phiếu chi còn hiệu lực trong sổ quỹ, sao kê kế toán. */
const LIVE = `v.is_deleted = false AND v.status = 'PAID' AND v.voucher_type = 'PAYMENT'`;
const VOUCHER = `v.id, v.voucher_code AS code, to_char(v.trans_date, 'YYYY-MM-DD') AS date,
  v.source_type AS source, v.amount::float8 AS amount, v.description,
  COALESCE((SELECT sum(x.amount) FROM payroll_payments_finance x
             WHERE x.voucher_id = v.id), 0)::float8 AS matched`;

export function loadRunLines(
  db: Db,
  month: string,
  branchId: string,
): Promise<Omit<PaymentLine, 'paid' | 'remaining' | 'matches'>[]> {
  return db.query(
    `SELECT l.id AS "lineId", l.employee_id AS "employeeId", l.net::float8 AS net,
            l.detail->>'employeeCode' AS "employeeCode", l.detail->>'fullName' AS "fullName"
       FROM payroll_run_lines_finance l
       JOIN payroll_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
      WHERE r.branch_id = $1 AND r.period = $2::date ORDER BY 4`,
    [branchId, dateOf(month, 1)],
  );
}

export function loadMatches(db: Db, lineIds: string[]): Promise<PayMatch[]> {
  return db.query(
    `SELECT p.id, p.line_id AS "lineId", p.voucher_id AS "voucherId", p.amount::float8 AS amount,
            v.voucher_code AS "voucherCode", to_char(v.trans_date, 'YYYY-MM-DD') AS date
       FROM payroll_payments_finance p
       LEFT JOIN cashflow_vouchers_management v ON v.id = p.voucher_id AND ${LIVE}
      WHERE p.line_id = ANY($1::uuid[]) ORDER BY v.trans_date, p.created_at`,
    [lineIds],
  );
}

/**
 * Phiếu chi từ đầu tháng lương tới hết hai tháng sau của chi nhánh.
 * Mặc định chỉ lấy mục đích chi lương; `all` lấy mọi phiếu chi để tìm khoản phân loại nhầm.
 */
export function loadVouchers(
  db: Db,
  month: string,
  branchId: string,
  all: boolean,
): Promise<PayVoucher[]> {
  return db.query(
    `SELECT ${VOUCHER} FROM cashflow_vouchers_management v
      WHERE ${LIVE} AND v.trans_date >= $1::date AND v.trans_date < $2::date
        AND (v.branch_id = $3 OR $3 = ANY(v.branch_ids))
        AND ($4 OR v.cashflow_purpose = 'SALARY')
      ORDER BY v.trans_date, v.voucher_code LIMIT 500`,
    [dateOf(month, 1), dateOf(shiftMonth(month, 3), 1), branchId, all],
  );
}

/** Khóa phiếu chi để hai người không cùng khớp vượt số tiền. */
export async function lockVoucher(
  db: Db,
  id: string,
  branchId: string,
): Promise<PayVoucher | null> {
  await db.query(
    'SELECT id FROM cashflow_vouchers_management WHERE id = $1 FOR UPDATE',
    [id],
  );
  const [row] = (await db.query(
    `SELECT ${VOUCHER} FROM cashflow_vouchers_management v
      WHERE v.id = $1 AND ${LIVE} AND (v.branch_id = $2 OR $2 = ANY(v.branch_ids))`,
    [id, branchId],
  )) as PayVoucher[];
  return row ?? null;
}
