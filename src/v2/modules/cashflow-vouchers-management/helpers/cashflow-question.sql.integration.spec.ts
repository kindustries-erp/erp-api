import { Client } from 'pg';
import { createSqlCapture } from '@/common/testing/sql-capture.testing';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import { parseCashflowQuestion } from './cashflow-question.rules';
import { cashflowQuestionConditions } from './cashflow-question.sql';

/** Mỗi câu chạm một nhóm điều kiện: ngày, tiền, số hóa đơn, dãy số trần, mã, chữ. */
const QUESTIONS = [
  '12500000',
  '45678',
  '12.500.000',
  'ngày 15/12',
  '15/12/2026',
  'hóa đơn số 45',
  'BNK-20261215-0123',
  'Công ty Mẫu A',
  'Công ty Mẫu A chuyển 12500000 ngày 15/12',
];

/** Câu SQL và tham số vị trí do TypeORM sinh ra, đúng như khi service chạy. */
async function compile(question: string) {
  const cap = await createSqlCapture([CashflowVoucherManagement]);
  const qb = cap.dataSource
    .getRepository(CashflowVoucherManagement)
    .createQueryBuilder('v')
    .select('v.id')
    .take(1);
  const conditions = cashflowQuestionConditions(
    parseCashflowQuestion(question),
  );
  for (const { sql, params } of conditions) qb.andWhere(sql, params);
  return qb.getQueryAndParameters();
}

describe('cashflowQuestionConditions', () => {
  it.each(QUESTIONS)('"%s": tham số ép kiểu số không dùng chung', async (q) => {
    const [sql] = await compile(q);
    const casted = [...sql.matchAll(/CAST\((\$\d+) AS numeric\)/g)];
    for (const [, param] of casted) {
      expect(sql.match(new RegExp(`\\${param}(?!\\d)`, 'g'))).toHaveLength(1);
    }
  });
});

/**
 * Chạy SQL trên Postgres thật, phiên chỉ đọc. Chỉ chạy khi đặt `CASHFLOW_QUESTION_DATABASE_URL`.
 */
const url = process.env.CASHFLOW_QUESTION_DATABASE_URL;
const describeWithDb = url ? describe : describe.skip;

describeWithDb('cashflowQuestionConditions trên Postgres', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString: url });
    await client.connect();
    await client.query('SET default_transaction_read_only = on');
  });
  afterAll(() => client.end());

  it.each(QUESTIONS)('"%s" chạy được', async (question) => {
    const [sql, params] = await compile(question);
    await expect(client.query(sql, params)).resolves.toBeDefined();
  });
});
