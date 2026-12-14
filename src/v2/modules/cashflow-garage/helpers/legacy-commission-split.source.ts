/**
 * Đọc dữ liệu cho bước `split` (chỉ SELECT). Một dòng mỗi vụ việc đã kết thúc ở KGara, hoàn thành ở ERP,
 * chưa sửa đè chi phí và có ít nhất một loại hoa hồng. Số tiền cùng quy tắc với
 * `rules/case-commission.rules.ts` và `legacy-source/legacy-case-commission.sql.ts`.
 */
import {
  CASE_PAYABLE_COMMISSIONS,
  COMMISSION_AMOUNT_PATTERN,
} from '../../cases-garage/rules/case-commission.rules';
import { casePayableCostSql } from '../../cases-garage/helpers/case-payable.sql';
import type { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';
import {
  type LegacySplitCase,
  SPLIT_KINDS,
} from './legacy-commission-split.plan';

export const RAW_KEYS = {
  general: 'TienFeedback',
  broker: CASE_PAYABLE_COMMISSIONS[0].rawKey,
  assessor: CASE_PAYABLE_COMMISSIONS[1].rawKey,
};

export const rawAmount = (key: string) =>
  `CASE WHEN (k.raw_data ->> '${key}') ~ '${COMMISSION_AMOUNT_PATTERN}' THEN (k.raw_data ->> '${key}')::numeric ELSE 0 END`;

const CONTENTS = SPLIT_KINDS.map((s) => `'${s.voucherContent}'`).join(', ');

const PAYABLE_LINES = `FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'PAYABLE' AND d.status <> 'VOID' AND d.is_deleted = false AND d.party_type NOT LIKE 'COMMISSION\\_%'`;

export const LEGACY_SPLIT_CASES_SQL = `
SELECT * FROM (
  SELECT k.id::text AS case_id, k.so_chung_tu AS code, k.bien_so_xe AS plate,
    TO_CHAR(k.ngay_hoan_thanh_cong_viec, 'YYYY-MM-DD') AS completed_on,
    (k.exclude_from_reports IS TRUE OR k.exclude_from_debt IS TRUE) AS excluded,
    ${rawAmount(RAW_KEYS.general)} AS general,
    ${rawAmount(RAW_KEYS.assessor)} AS assessor,
    ${rawAmount(RAW_KEYS.broker)} AS broker,
    COALESCE(${casePayableCostSql('c')}, 0) AS payable_cost,
    COALESCE((SELECT SUM(st.amount) FROM kgara_case_settlements st
      WHERE st.case_id = k.id AND st.settlement_type = 'PAYMENT'), 0) AS regular_paid,
    COALESCE((SELECT jsonb_object_agg(v.content, v.total) FROM (
      SELECT cv.payment_content AS content, SUM(cv.amount) AS total FROM kgara_cashflow_vouchers cv
      WHERE cv.case_id = k.id AND cv.voucher_type = 'PAYMENT' AND cv.payment_status = 'PAID'
        AND cv.payment_content IN (${CONTENTS}) GROUP BY cv.payment_content) v), '{}'::jsonb) AS vouchers,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('type', cs.commission_type, 'method', cs.method,
      'source', cs.source, 'amount', cs.amount)) FROM commission_settlements_garage cs
      WHERE cs.case_id = k.id AND cs.is_deleted = false), '[]'::jsonb) AS settlements,
    (SELECT COUNT(*) ${PAYABLE_LINES})::int AS ledger_lines,
    COALESCE((SELECT SUM(d.balance_amount) ${PAYABLE_LINES}), 0) AS ledger_balance
  FROM kgara_cases k
  JOIN cases_garage c ON c.id = k.id
  WHERE k.tinh_trang_dich_vu = 3 AND k.kgara_deleted_at IS NULL
    AND c.status = 'COMPLETED' AND c.is_deleted = false
    AND NOT jsonb_exists(COALESCE(c.overrides, '{}'::jsonb), 'cost')
) x
WHERE x.general > 0 OR x.assessor > 0 OR x.broker > 0
ORDER BY x.completed_on NULLS FIRST, x.code, x.case_id`;

type Row = Record<string, unknown>;

const num = (v: unknown) => Number(v ?? 0) || 0;

export function toLegacySplitCase(row: Row): LegacySplitCase {
  const vouchers = (row.vouchers ?? {}) as Record<string, unknown>;
  const settlements = (row.settlements ?? []) as Row[];
  return {
    caseId: String(row.case_id),
    code: String(row.code ?? row.case_id),
    plate: (row.plate as string | null) ?? null,
    completedOn: (row.completed_on as string | null) ?? null,
    excluded: row.excluded === true,
    dues: {
      general: num(row.general),
      assessor: num(row.assessor),
      broker: num(row.broker),
    },
    payableCost: num(row.payable_cost),
    regularPaid: num(row.regular_paid),
    commissionVouchers: Object.fromEntries(
      Object.entries(vouchers).map(([k, v]) => [k, num(v)]),
    ),
    settlements: settlements.map((s) => ({
      type: s.type as CommissionSettlementGarage['commissionType'],
      method: s.method as CommissionSettlementGarage['method'],
      source: s.source as CommissionSettlementGarage['source'],
      amount: num(s.amount),
    })),
    ledgerLines: num(row.ledger_lines),
    ledgerBalance: num(row.ledger_balance),
  };
}

/** Khoản `AUTO_SPLIT` đang có hiệu lực, khóa `<case>|<loại>`. */
export const ACTIVE_AUTO_SPLIT_SQL = `SELECT case_id::text AS case_id, commission_type AS type FROM commission_settlements_garage WHERE source = 'AUTO_SPLIT' AND is_deleted = false`;

export const INSERT_AUTO_SPLIT_SQL = `INSERT INTO commission_settlements_garage (case_id, commission_type, amount, method, source, paid_date, note, batch_id, created_by)
SELECT $1::uuid, $2::varchar, $3::numeric, 'WITHIN_PAID', 'AUTO_SPLIT', NULL, $4::text, $5::varchar, $6::varchar
WHERE NOT EXISTS (SELECT 1 FROM commission_settlements_garage WHERE case_id = $1::uuid AND commission_type = $2::varchar AND source = 'AUTO_SPLIT' AND is_deleted = false)
RETURNING id::text AS id`;

/** Khoản kế toán đã nạp còn hiệu lực, khóa `<case>|<loại>`. */
export const ACTIVE_ACCOUNTANT_SQL = `SELECT case_id::text AS case_id, commission_type AS type FROM commission_settlements_garage WHERE source = 'ACCOUNTANT_LIST' AND is_deleted = false`;

export const INSERT_ACCOUNTANT_SQL = `INSERT INTO commission_settlements_garage (case_id, commission_type, amount, method, source, paid_date, note, batch_id, created_by)
SELECT $1::uuid, $2::varchar, $3::numeric, $4::varchar, 'ACCOUNTANT_LIST', $5::date, $6::text, $7::varchar, $8::varchar
WHERE NOT EXISTS (SELECT 1 FROM commission_settlements_garage WHERE case_id = $1::uuid AND commission_type = $2::varchar AND source = 'ACCOUNTANT_LIST' AND is_deleted = false)
RETURNING id::text AS id`;

export const BATCH_ROWS_SQL = `SELECT cs.id::text AS id, k.so_chung_tu AS code, cs.commission_type AS type, cs.method, cs.source, cs.amount
FROM commission_settlements_garage cs LEFT JOIN kgara_cases k ON k.id = cs.case_id
WHERE cs.batch_id = $1 AND cs.is_deleted = false ORDER BY k.so_chung_tu, cs.commission_type`;

export const SOFT_DELETE_BATCH_SQL = `UPDATE commission_settlements_garage SET is_deleted = true, deleted_at = now(), updated_at = now()
WHERE batch_id = $1 AND is_deleted = false RETURNING id::text AS id`;
