import type { EntityManager } from 'typeorm';
import { findGarageDefaultBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';

type Queryable = Pick<EntityManager, 'query'>;

export interface GarageDepreciationRow {
  /** `YYYY-MM` */
  period: string;
  amount: number;
}

/**
 * Khấu hao, phân bổ mà Garage chịu theo từng tháng đã chốt ở sổ tài sản (phần chia cho chi nhánh của Garage).
 * Chỉ đọc, dùng chung cho lãi lỗ Garage và trang chi phí.
 */
export async function garageDepreciation(
  m: Queryable,
  from: string,
  to: string,
): Promise<GarageDepreciationRow[]> {
  const branch = await findGarageDefaultBranch(m);
  if (!branch) return [];
  return m.query(
    `SELECT to_char(l.period, 'YYYY-MM') AS period, sum((s.value->>'amount')::numeric)::float8 AS amount
       FROM fixed_asset_run_lines_finance l
       JOIN fixed_asset_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
       CROSS JOIN LATERAL jsonb_array_elements(l.splits) AS s(value)
      WHERE l.period BETWEEN $1::date AND $2::date AND s.value->>'branchId' = $3
      GROUP BY 1 ORDER BY 1`,
    [`${from}-01`, `${to}-01`, branch.branchId],
  );
}
