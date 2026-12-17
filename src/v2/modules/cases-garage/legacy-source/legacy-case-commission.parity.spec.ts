/**
 * Chạy SQL "hoa hồng đã trả" của V2 trên Postgres thật bằng dữ liệu giả dựng trong CTE (không đọc,
 * không ghi bảng nào), phiên chỉ đọc, với cùng bộ ca của V1. Chỉ chạy khi đặt
 * `KGARA_PARITY_DATABASE_URL`:
 *   KGARA_PARITY_DATABASE_URL=<DB test> bunx jest case-commission.parity
 */
import { Client } from 'pg';
import { KGARA_COMMISSION_CASES } from '@/kgara-api-core/utils/kgara-commission.cases';
import { KGARA_SUPPLIER_EXCESS_CASES } from '@/kgara-api-core/utils/kgara-supplier-excess.cases';
import {
  LEGACY_COMMISSION_PAID_SQL,
  LEGACY_SUPPLIER_EXCESS_SQL,
} from './legacy-case-commission.sql';

const url = process.env.KGARA_PARITY_DATABASE_URL;
const describeWithDb = url ? describe : describe.skip;

const SQL = `
  WITH cases_garage AS (
    SELECT 'case-1'::text AS id, $1::text AS status, $2::jsonb AS overrides
  ), kgara_cases AS (
    SELECT 'case-1'::text AS id, $3::jsonb AS raw_data
  ), cashflow_voucher_case_splits_garage AS (
    SELECT NULL::text AS voucher_id, NULL::text AS case_id, 0::numeric AS amount,
      false AS is_deleted WHERE false
  ), cashflow_vouchers_garage AS (
    SELECT n::text AS id, 'case-1'::text AS case_id, v->>'voucherType' AS voucher_type,
      v->>'paymentStatus' AS status, v->>'paymentContent' AS payment_content,
      (v->>'amount')::numeric AS amount, false AS is_deleted,
      NULL::text AS payer_type, NULL::text AS payment_method, NULL::date AS trans_date,
      NULL::text AS partner_name, NULL::text AS note, NULL::text AS voucher_code,
      NULL::text AS cashflow_management_id, now() AS created_at
    FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS t(v, n)
  ), commission_settlements_garage AS (
    SELECT 'case-1'::text AS case_id, s->>'commissionType' AS commission_type,
      s->>'method' AS method, (s->>'amount')::numeric AS amount,
      (s->>'isDeleted')::boolean AS is_deleted
    FROM jsonb_array_elements($5::jsonb) s
  )
  SELECT ${LEGACY_COMMISSION_PAID_SQL} AS paid FROM cases_garage AS "c"`;

describeWithDb('hoa hồng đã trả của V2 bằng V1', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({
      connectionString: url,
      options: '-c default_transaction_read_only=on',
    });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
  });

  const paid = async (
    c: (typeof KGARA_COMMISSION_CASES)[number],
    overrides: Record<string, unknown> = {},
  ) => {
    const status = c.tinhTrangDichVu === 3 ? 'COMPLETED' : 'IN_PROGRESS';
    const { rows } = await client.query<{ paid: string }>(SQL, [
      status,
      JSON.stringify(overrides),
      JSON.stringify(c.rawData),
      JSON.stringify(c.vouchers),
      JSON.stringify(c.settlements),
    ]);
    return Number(rows[0].paid);
  };

  it.each(KGARA_COMMISSION_CASES)('$name', async (c) => {
    await expect(paid(c)).resolves.toBe(c.expected.paid.addedToPaid);
  });

  it('chi phí đã sửa đè ở V2 thì không cộng', async () => {
    for (const c of KGARA_COMMISSION_CASES) {
      await expect(paid(c, { cost: true })).resolves.toBe(0);
    }
  });

  it.each(KGARA_SUPPLIER_EXCESS_CASES)('chi vượt NCC: $name', async (c) => {
    const excess = async (status: string, overrides: object) => {
      // HH chung 5 nằm trong chi phí, không thuộc số phải trả
      const { rows } = await client.query<{ excess: string }>(
        `WITH cashflow_voucher_case_splits_garage AS (
    SELECT NULL::text AS voucher_id, NULL::text AS case_id, 0::numeric AS amount,
      false AS is_deleted WHERE false
  ), cashflow_vouchers_garage AS (
    SELECT n::text AS id, 'case-1'::text AS case_id, 'PAYMENT'::text AS voucher_type,
      'PAID'::text AS status, NULL::text AS payment_content, p::numeric AS amount,
      false AS is_deleted, NULL::text AS payer_type, NULL::text AS payment_method,
      NULL::date AS trans_date, NULL::text AS partner_name, NULL::text AS note,
      NULL::text AS voucher_code, NULL::text AS cashflow_management_id, now() AS created_at
    FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS t(p, n)
  ), debts_garage AS (
    SELECT 'case-1'::text AS case_id, 'PAYABLE'::text AS direction, l->>'partyType' AS party_type,
      (l->>'amount')::numeric AS original_amount, COALESCE(l->>'status', 'OPEN') AS status,
      COALESCE((l->>'isDeleted')::boolean, false) AS is_deleted
    FROM jsonb_array_elements($2::jsonb) l
  ), commission_settlements_garage AS (
    SELECT 'case-1'::text AS case_id, s->>'commissionType' AS commission_type,
      s->>'method' AS method, (s->>'amount')::numeric AS amount,
      COALESCE((s->>'isDeleted')::boolean, false) AS is_deleted
    FROM jsonb_array_elements($3::jsonb) s
  ), cases_garage AS (
          SELECT 'case-1'::text AS id, $5::text AS status, $6::jsonb AS overrides,
            $4::numeric + 5 AS cost, 5::numeric AS kgara_commission_amount
        )
        SELECT ${LEGACY_SUPPLIER_EXCESS_SQL} AS excess FROM cases_garage AS "c"`,
        [
          JSON.stringify(c.payments),
          JSON.stringify(c.lines),
          JSON.stringify(c.settlements),
          c.payable,
          status,
          JSON.stringify(overrides),
        ],
      );
      return Number(rows[0].excess);
    };

    await expect(excess('COMPLETED', {})).resolves.toBe(c.expected);
    await expect(excess('IN_PROGRESS', {})).resolves.toBe(0);
    await expect(excess('COMPLETED', { cost: true })).resolves.toBe(0);
  });
});
