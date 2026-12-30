import { Client } from 'pg';
import {
  CASES_BY_AMOUNT_SQL,
  CASES_BY_CODE_SQL,
  CASES_BY_NAME_SQL,
  CASES_BY_PLATE_SQL,
} from './case-question.sql';

/** Chạy SQL trên Postgres thật, phiên chỉ đọc. Chỉ chạy khi đặt `CASE_QUESTION_DATABASE_URL`. */
const url = process.env.CASE_QUESTION_DATABASE_URL;
const describeWithDb = url ? describe : describe.skip;

const QUERIES: [string, string, unknown][] = [
  ['biển số', CASES_BY_PLATE_SQL, 'xe51k12345'],
  ['mã phiếu', CASES_BY_CODE_SQL, ['%26120065']],
  ['tên khách', CASES_BY_NAME_SQL, ['%cong ty%']],
  ['số tiền', CASES_BY_AMOUNT_SQL, [12_500_000]],
];

describeWithDb('SQL tìm phiếu theo câu hỏi trên Postgres', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString: url });
    await client.connect();
    await client.query('SET default_transaction_read_only = on');
  });
  afterAll(() => client.end());

  it.each(QUERIES)('%s: chạy được, lọc theo chi nhánh', async (_n, sql, p) => {
    await expect(client.query(sql, [null, p])).resolves.toBeDefined();
    const outside = await client.query(sql, [
      '00000000-0000-0000-0000-000000000000',
      p,
    ]);
    expect(outside.rows).toEqual([]);
  });

  it('số tiền so với số đã làm tròn tới đồng', async () => {
    const { rows } = await client.query<{ id: string; amount: string }>(
      `SELECT id, round(total_amount_with_tax)::text AS amount FROM cases_garage
        WHERE is_deleted = false AND external_deleted_at IS NULL
          AND total_amount_with_tax > 0
        ORDER BY total_amount_with_tax = round(total_amount_with_tax) LIMIT 1`,
    );
    if (!rows.length) return;
    const found = await client.query<{ id: string; matchedBy: string[] }>(
      CASES_BY_AMOUNT_SQL,
      [null, [rows[0].amount]],
    );
    const hit = found.rows.find((r) => r.id === rows[0].id);
    expect(hit?.matchedBy).toContain('TOTAL');
  });
});
