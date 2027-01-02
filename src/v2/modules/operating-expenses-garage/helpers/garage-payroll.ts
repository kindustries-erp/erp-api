import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { findGarageDefaultBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';

type Queryable = Pick<EntityManager, 'query'>;

export const STAFF_COST_KEY = 'NHAN_SU';
/** Từ tháng này lãi lỗ Garage lấy chi phí nhân sự từ lương; 01/2027 còn chạy song song với Excel. */
export const AUTO_PAYROLL_FROM = '2027-02';

export interface GaragePayrollRow {
  /** `YYYY-MM` */
  period: string;
  amount: number;
}

/**
 * Lương và bảo hiểm Garage chịu, mỗi tháng Garage đã chốt lương một dòng. Gồm cả phần người do chi nhánh khác trả
 * nhưng chia chi phí về Garage. Không gồm hoa hồng vì lãi lỗ đã có dòng hoa hồng riêng.
 * Tháng Garage chưa chốt thì không có dòng, khi đó lãi lỗ vẫn dùng số nhập tay.
 */
export async function garagePayroll(
  m: Queryable,
  from: string,
  to: string,
): Promise<GaragePayrollRow[]> {
  const start = from < AUTO_PAYROLL_FROM ? AUTO_PAYROLL_FROM : from;
  if (start > to) return [];
  const branch = await findGarageDefaultBranch(m);
  if (!branch) return [];
  return m.query(
    `SELECT to_char(g.period, 'YYYY-MM') AS period, coalesce(x.amount, 0)::float8 AS amount
       FROM payroll_runs_finance g
       LEFT JOIN LATERAL (
         SELECT round(sum((c->>'amount')::numeric * (l.employer_cost - i.commission) / l.employer_cost)) AS amount
           FROM payroll_run_lines_finance l
           CROSS JOIN LATERAL jsonb_array_elements(l.detail->'costs') c
           CROSS JOIN LATERAL (
             SELECT coalesce(sum((v->>'amount')::numeric), 0) AS commission
               FROM jsonb_array_elements(l.detail->'items') v WHERE v->>'kind' = 'COMMISSION') i
          WHERE l.period = g.period AND l.employer_cost > 0 AND c->>'branchId' = g.branch_id::text
       ) x ON true
      WHERE g.branch_id = $3 AND g.is_deleted = false AND g.period BETWEEN $1::date AND $2::date
      ORDER BY 1`,
    [`${start}-01`, `${to}-01`, branch.branchId],
  );
}

const monthKey = (year: number | string, month: number | string) =>
  `${year}-${String(month).padStart(2, '0')}`;

/** Các tháng (trong số đưa vào) mà chi phí nhân sự đã lấy từ lương. */
export async function payrollMonths(
  m: Queryable,
  categoryKey: string,
  periods: { year: number; month: number }[],
): Promise<Set<string>> {
  if (categoryKey !== STAFF_COST_KEY || !periods.length) return new Set();
  const keys = periods.map((p) => monthKey(p.year, p.month)).sort();
  const rows = await garagePayroll(m, keys[0], keys[keys.length - 1]);
  return new Set(rows.map((r) => r.period));
}

export const inMonths = (
  months: Set<string>,
  p: { year: number; month: number },
): boolean => months.has(monthKey(p.year, p.month));

/** Chặn nhập tay chi phí nhân sự ở tháng đã lấy từ lương, để lãi lỗ không trừ hai lần. */
export async function assertNotAutoPayroll(
  m: Queryable,
  row: {
    categoryKey: string;
    periodYear: number | string;
    periodMonth: number | string;
  },
): Promise<void> {
  const period = {
    year: Number(row.periodYear),
    month: Number(row.periodMonth),
  };
  const months = await payrollMonths(m, row.categoryKey, [period]);
  if (inMonths(months, period)) {
    throw new BadRequestException(
      'Garage đã chốt lương tháng này nên chi phí nhân sự lấy từ bảng lương. Chi phí khác ngoài lương hãy chọn loại khác.',
    );
  }
}
