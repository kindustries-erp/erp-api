import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { assertMonth, firstDay } from '../helpers/payroll-period.helper';
import { loadBranches } from '../helpers/payroll.sql';
import type { PayrollSummary, SummaryGroup } from '../payroll.types';

type SummaryRow = Omit<PayrollSummary['rows'][number], 'label'>;

/** Cách gộp: theo dòng lương (chi nhánh trả) và theo phần chia chi phí (chi nhánh chịu). */
const GROUPS: Record<SummaryGroup, { paid: string; borne: string }> = {
  BRANCH: { paid: 'r.branch_id::text', borne: `c->>'branchId'` },
  MONTH: {
    paid: `to_char(l.period, 'YYYY-MM')`,
    borne: `to_char(l.period, 'YYYY-MM')`,
  },
  DEPARTMENT: {
    paid: `coalesce(trim(e.department), '')`,
    borne: `coalesce(trim(e.department), '')`,
  },
};
const LINES = `payroll_run_lines_finance l
       JOIN payroll_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
       LEFT JOIN employees_management e ON e.id = l.employee_id`;
const detail = (path: string) =>
  `coalesce(sum((l.detail#>>'{result,${path}}')::numeric), 0)`;

/** Tổng hợp lương đã chốt của nhiều tháng. Là câu truy vấn cộng, không lưu bản thứ hai. */
@Injectable()
export class PayrollSummaryService {
  constructor(private readonly dataSource: DataSource) {}

  async summary(
    from: string,
    to: string,
    groupBy: SummaryGroup,
    branchId?: string,
  ): Promise<PayrollSummary> {
    assertMonth(from);
    assertMonth(to);
    if (from > to) {
      throw new BadRequestException('Tháng bắt đầu phải trước tháng kết thúc');
    }
    const m = this.dataSource.manager;
    const { paid, borne } = GROUPS[groupBy];
    const rows: SummaryRow[] = await m.query(
      `WITH paid AS (
         SELECT ${paid} AS key, count(DISTINCT r.id)::int AS runs,
                count(DISTINCT l.employee_id)::int AS employees, sum(l.gross) AS gross,
                ${detail('insurance,employeeTotal')} AS employee_insurance,
                ${detail('insurance,employerTotal')} AS employer_insurance,
                ${detail('tax')} AS tax, ${detail('deductions')} AS deductions,
                sum(l.net) AS net, sum(l.employer_cost) AS employer_cost
           FROM ${LINES}
          WHERE l.period BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR r.branch_id = $3::uuid)
          GROUP BY 1
       ), borne AS (
         SELECT ${borne} AS key, sum((c->>'amount')::numeric) AS amount
           FROM ${LINES} CROSS JOIN LATERAL jsonb_array_elements(l.detail->'costs') c
          WHERE l.period BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR c->>'branchId' = $3::text)
          GROUP BY 1
       )
       SELECT key, coalesce(p.runs, 0) AS runs, coalesce(p.employees, 0) AS employees,
              coalesce(p.gross, 0)::float8 AS gross,
              coalesce(p.employee_insurance, 0)::float8 AS "employeeInsurance",
              coalesce(p.employer_insurance, 0)::float8 AS "employerInsurance",
              coalesce(p.tax, 0)::float8 AS tax, coalesce(p.deductions, 0)::float8 AS deductions,
              coalesce(p.net, 0)::float8 AS net, coalesce(p.employer_cost, 0)::float8 AS "employerCost",
              coalesce(b.amount, 0)::float8 AS "costBorne"
         FROM paid p FULL JOIN borne b USING (key) ORDER BY key`,
      [firstDay(from), firstDay(to), branchId ?? null],
    );
    // Phòng ban của một chi nhánh: bỏ phần do chi nhánh khác trả, vì nhóm nhỏ dễ lộ lương từng người
    const hideBorne = groupBy === 'DEPARTMENT' && !!branchId;
    const names =
      groupBy === 'BRANCH'
        ? new Map(
            (await loadBranches(m)).map((b) => [b.id, `${b.code} · ${b.name}`]),
          )
        : null;
    return {
      from,
      to,
      groupBy,
      rows: rows
        .filter((row) => !hideBorne || row.runs > 0)
        .map((row) => ({
          ...row,
          label: names?.get(row.key) ?? row.key,
          costBorne: hideBorne ? null : row.costBorne,
        })),
    };
  }
}
