/**
 * Chạy mảnh SQL trên Postgres thật bằng dữ liệu giả dựng trong CTE (không đọc, không ghi bảng nào),
 * trong phiên chỉ đọc. Chỉ chạy khi đặt `KGARA_PARITY_DATABASE_URL` (CI không có DB nên bỏ qua):
 *   KGARA_PARITY_DATABASE_URL=<DB test> bunx jest kgara-commission.parity
 */
import { Client } from 'pg';
import {
  KGARA_COMMISSION_CASES,
  KGARA_COMMISSION_SPLIT_CASES,
} from './kgara-commission.cases';
import {
  caseCostSql,
  caseProfitSql,
  commissionPaidSql,
  commissionSql,
  supplierExcessSql,
  unassignedGeneralCommissionSql,
} from './kgara-commission.sql';
import { KGARA_SUPPLIER_EXCESS_CASES } from './kgara-supplier-excess.cases';

const url = process.env.KGARA_PARITY_DATABASE_URL;
const describeWithDb = url ? describe : describe.skip;

describeWithDb('mảnh SQL hoa hồng cho cùng kết quả với bản TS', () => {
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

  const num = (v: unknown) => (v === null ? null : Number(v));

  it.each(KGARA_COMMISSION_CASES)('$name', async (c) => {
    const split = (alias: string) => `
      WITH kgara_cashflow_vouchers AS (
        SELECT 'case-1'::text AS case_id, v->>'voucherType' AS voucher_type,
          v->>'paymentStatus' AS payment_status, v->>'paymentContent' AS payment_content,
          (v->>'amount')::numeric AS amount
        FROM jsonb_array_elements($1::jsonb) v
      ), commission_settlements_garage AS (
        SELECT 'case-1'::text AS case_id, s->>'commissionType' AS commission_type,
          s->>'method' AS method, (s->>'amount')::numeric AS amount,
          (s->>'isDeleted')::boolean AS is_deleted
        FROM jsonb_array_elements($6::jsonb) s
      ), kase AS (
        SELECT 'case-1'::text AS id, $2::int AS tinh_trang_dich_vu, $3::jsonb AS raw_data,
          $4::numeric AS cost, $5::numeric AS profit
      )
      SELECT ${commissionSql(alias, 'general')} AS general,
        ${commissionSql(alias, 'assessor')} AS assessor,
        ${commissionSql(alias, 'broker')} AS broker,
        ${caseCostSql(`"${alias}"."cost"`, alias)} AS cost,
        ${caseProfitSql(`"${alias}"."profit"`, alias)} AS profit,
        ${commissionPaidSql(alias)} AS paid
      FROM kase AS "${alias}"`;

    const { rows } = await client.query(split('case'), [
      JSON.stringify(c.vouchers),
      c.tinhTrangDichVu,
      JSON.stringify(c.rawData),
      c.recordedCost,
      c.recordedProfit,
      JSON.stringify(c.settlements),
    ]);
    const row = rows[0] as Record<string, unknown>;

    expect({
      commissions: {
        general: num(row.general),
        assessor: num(row.assessor),
        broker: num(row.broker),
      },
      cost: num(row.cost),
      profit: num(row.profit),
      paid: num(row.paid),
    }).toEqual({ ...c.expected, paid: c.expected.paid.addedToPaid });
  });

  it.each(KGARA_COMMISSION_SPLIT_CASES)('chưa phân bên: $name', async (c) => {
    const unassigned = unassignedGeneralCommissionSql(
      { khSql: 'c.kh', bhSql: 'c.bh', totalSql: 'c.total' },
      'c',
    );
    const { rows } = await client.query(
      `WITH c AS (SELECT 3 AS tinh_trang_dich_vu, $1::jsonb AS raw_data,
         $2::numeric AS kh, $3::numeric AS bh, $4::numeric AS total)
       SELECT ${unassigned} AS unassigned FROM c`,
      [
        JSON.stringify({ TienFeedback: c.general }),
        c.split.dueKH,
        c.split.dueBH,
        c.total,
      ],
    );

    expect(num(rows[0].unassigned)).toBe(c.unassigned);
  });

  it.each(KGARA_SUPPLIER_EXCESS_CASES)('chi vượt NCC: $name', async (c) => {
    const { rows } = await client.query(
      `WITH kgara_case_settlements AS (
    SELECT 'case-1'::text AS case_id, 'PAYMENT'::text AS settlement_type, p::numeric AS amount
    FROM jsonb_array_elements_text($1::jsonb) p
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
  ), kase AS (
        SELECT 'case-1'::text AS id, $4::numeric AS payable
      )
      SELECT ${supplierExcessSql('c', '"c"."payable"')} AS excess FROM kase AS "c"`,
      [
        JSON.stringify(c.payments),
        JSON.stringify(c.lines),
        JSON.stringify(c.settlements),
        c.payable,
      ],
    );

    expect(num(rows[0].excess)).toBe(c.expected);
  });
});
