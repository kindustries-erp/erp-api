/** Câu đọc (chỉ đọc) cho script đối chiếu cases-garage với dữ liệu gốc KGara. */

/** Giờ tường VN trong `raw_data` (chuỗi, có thể kèm múi giờ) → instant. */
const rawInstant = (key: string) => `(CASE
  WHEN k.raw_data->>'${key}' ~ '(Z|[+-]\\d{2}:?\\d{2})$' THEN (k.raw_data->>'${key}')::timestamptz
  WHEN k.raw_data->>'${key}' ~ '^\\d{4}-\\d{2}-\\d{2}'
    THEN (k.raw_data->>'${key}')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
END)`;

const vnColumn = (column: string) =>
  `(k.${column} AT TIME ZONE 'Asia/Ho_Chi_Minh')`;

/** [thuộc tính (khóa override), cột V2, instant mong đợi]. */
export const SOURCE_DATE_CHECKS: ReadonlyArray<
  readonly [prop: string, column: string, expected: string]
> = [
  ['issuedAt', 'issued_at', vnColumn('ngay_phat_sinh')],
  ['receivedAt', 'received_at', vnColumn('ngay_tiep_nhan')],
  ['completedAt', 'completed_at', vnColumn('ngay_hoan_thanh_cong_viec')],
  ['deliveredAt', 'delivered_at', vnColumn('ngay_giao_xe_full')],
  ['startedAt', 'started_at', rawInstant('NgayBatDauSuaChua')],
  [
    'expectedCompletionAt',
    'expected_completion_at',
    rawInstant('NgayDuKienHoanThanh'),
  ],
];

/** Phiếu có ngày lệch nguồn; ô đã sửa đè ở V2 được bỏ qua. So tới mili giây. */
export const buildSourceDateSql = ([
  prop,
  column,
  expected,
]: (typeof SOURCE_DATE_CHECKS)[number]) => `
SELECT g.case_code, g.${column}::text AS stored, (${expected})::text AS expected
FROM cases_garage g JOIN kgara_cases k ON k.id = g.id
WHERE g.origin = 'KGARA_SYNC' AND NOT COALESCE(g.overrides ? '${prop}', false)
  AND date_trunc('milliseconds', g.${column}) IS DISTINCT FROM date_trunc('milliseconds', ${expected})
ORDER BY g.case_code`;

export const SOURCE_CASES_SQL = `
SELECT g.case_code, g.quote_detail, g.overrides, k.raw_data
FROM cases_garage g JOIN kgara_cases k ON k.id = g.id
WHERE g.origin = 'KGARA_SYNC' ORDER BY g.case_code`;

export const SOURCE_LINES_SQL = `
SELECT g.case_code, l.id, l.overrides, l.print_group_name, l.is_insurance,
  l.insurance_approved_amount, l.total_cost, l.cost_allocation_type, r.line AS raw_line
FROM case_lines_garage l
JOIN cases_garage g ON g.id = l.case_id
JOIN kgara_cases k ON k.id = g.id
LEFT JOIN LATERAL (
  SELECT e AS line FROM jsonb_array_elements(CASE
    WHEN jsonb_typeof(k.raw_data->'ListPhieuDichVuChiTiet') = 'array'
    THEN k.raw_data->'ListPhieuDichVuChiTiet' ELSE '[]'::jsonb END) e
  WHERE lower(btrim(e->>'HdPhieuDichVuChiTietID')) = lower(btrim(l.external_id))
  LIMIT 1) r ON true
WHERE g.origin = 'KGARA_SYNC' AND l.external_id IS NOT NULL ORDER BY l.id`;

/** Mã băm từng cột của mỗi dòng, bỏ các cột được phép đổi (`$1`). */
export const buildBaselineSql = (
  table: 'cases_garage' | 'case_lines_garage',
) => `
SELECT t.id, (SELECT jsonb_object_agg(c.key, md5(c.value::text))
  FROM jsonb_each(to_jsonb(t) - $1::text[]) c) AS cols
FROM ${table} t ORDER BY t.id`;
