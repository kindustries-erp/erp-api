import { Client } from 'pg';
import { resolveCostBreakdown } from '../rules/case-money.rules';
import {
  CASE_PAYABLE_SPLIT_ROWS_SQL,
  PAYABLE_COMMISSION_SQL,
  PAYABLE_OTHER_SQL,
  PAYABLE_OUTSOURCE_SQL,
  PAYABLE_PARTS_SQL,
} from './legacy-case-payable-breakdown.sql';

describe('SQL tách phải trả theo bút toán', () => {
  it('mỗi khoản lọc đúng tài khoản, khoản Khác trừ cả ba khỏi số phải trả', () => {
    expect(PAYABLE_PARTS_SQL).toContain(`IN ('1541')`);
    expect(PAYABLE_OUTSOURCE_SQL).toContain(`IN ('1542')`);
    expect(PAYABLE_COMMISSION_SQL).toContain(`IN ('1543')`);
    expect(PAYABLE_OTHER_SQL).toContain(`IN ('1541', '1542', '1543')`);
    expect(PAYABLE_OTHER_SQL).toContain('"c"."kgara_commission_amount"');
  });

  it('chưa có chi phí hoặc không có bút toán thì null', () => {
    for (const sql of [PAYABLE_PARTS_SQL, PAYABLE_OTHER_SQL]) {
      expect(sql).toMatch(/^CASE WHEN "c"\."cost" IS NOT NULL THEN/);
      expect(sql).toContain('CASE WHEN COUNT(*) = 0 THEN NULL');
    }
  });

  it('truy vấn trang nhận mảng id và bỏ phiếu không tách được', () => {
    expect(CASE_PAYABLE_SPLIT_ROWS_SQL).toContain('ANY($1::uuid[])');
    expect(CASE_PAYABLE_SPLIT_ROWS_SQL).toMatch(/"x"\."parts" IS NOT NULL$/);
  });
});

/**
 * Chạy SQL trên Postgres thật bằng dữ liệu giả trong CTE (không đọc bảng thật), phiên chỉ đọc, rồi so với
 * `resolveCostBreakdown`. Chỉ chạy khi đặt `KGARA_PARITY_DATABASE_URL`.
 */
const url = process.env.KGARA_PARITY_DATABASE_URL;
const describeWithDb = url ? describe : describe.skip;

const CASE_ID = '00000000-0000-0000-0000-000000000001';
const SQL = `
  WITH cases_garage AS (
    SELECT $1::uuid AS id, $2::numeric AS cost, $3::numeric AS kgara_commission_amount,
      $4::jsonb AS overrides
  ), kgara_cases AS (
    SELECT $1::uuid AS id, 'HD1'::text AS hd_phieu_dich_vu_id, 'SC1'::text AS so_chung_tu,
      'B1'::text AS branch_external_id
  ), kgara_gross_profit AS (
    SELECT 'HD1'::text AS hd_phieu_dich_vu_id, 'SC1'::text AS vu_viec_code,
      'B1'::text AS branch_external_id, jsonb_build_object('journal_items', $5::jsonb) AS raw_data,
      now() AS updated_at
  )
  ${CASE_PAYABLE_SPLIT_ROWS_SQL.replace('ANY($1::uuid[])', '$1::uuid')}`;

const CASES = [
  {
    name: 'đủ ba tài khoản, có chiết khấu 521 và bút toán khác',
    cost: 1_300,
    general: 100,
    items: [
      { TaiKhoanNoCode: '1541', ChiPhi: 500 },
      { TaiKhoanNoCode: '1542', ChiPhi: 300 },
      { TaiKhoanNoCode: '1543', GiaTriTien: 200 },
      { TaiKhoanNoCode: '521', ChiPhi: 50 },
      { TaiKhoanNoCode: '6421', ChiPhi: 120 },
    ],
  },
  {
    name: 'bút toán âm tính là 0, ChiPhi null lấy GiaTriTien',
    cost: 900,
    general: 0,
    items: [
      { TaiKhoanNoCode: ' 1541 ', ChiPhi: '400' },
      { TaiKhoanNoCode: '1542', ChiPhi: -80 },
      { TaiKhoanNoCode: '1543', ChiPhi: null, GiaTriTien: 150 },
    ],
  },
];

describeWithDb('SQL tách phải trả bằng resolveCostBreakdown', () => {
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

  const run = async (
    cost: number | null,
    general: number,
    items: unknown[],
    overrides: object = {},
  ) => {
    const { rows } = await client.query<{
      parts: number;
      outsource: number;
      commission: number;
      other: number;
    }>(SQL, [
      CASE_ID,
      cost,
      general,
      JSON.stringify(overrides),
      JSON.stringify(items),
    ]);
    return rows[0] ?? null;
  };

  it.each(CASES)('$name', async (c) => {
    const row = await run(c.cost, c.general, c.items);
    const b = resolveCostBreakdown(c.cost, c.items, c.general)!;
    expect(row).toEqual({
      caseId: CASE_ID,
      parts: b.parts,
      outsource: b.outsource,
      commission: b.commission,
      other: b.other + b.unreconciled,
    });
    expect(row!.parts + row!.outsource + row!.commission + row!.other).toBe(
      c.cost - c.general,
    );
  });

  it('chi phí sửa đè thì HH chung không trừ khỏi phải trả', async () => {
    const row = await run(1_000, 100, CASES[0].items, { cost: 1_000 });
    expect(row!.parts + row!.outsource + row!.commission + row!.other).toBe(
      1_000,
    );
  });

  it('chưa có chi phí hoặc không có bút toán thì không có dòng', async () => {
    await expect(run(null, 0, CASES[0].items)).resolves.toBeNull();
    await expect(run(500, 0, [])).resolves.toBeNull();
  });
});
