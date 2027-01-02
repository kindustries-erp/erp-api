import type { QueryRunner } from 'typeorm';

import {
  SALE_PURPOSES,
  SeedSaleInvoicePurposes20270102150000,
} from './20270102150000-seed-sale-invoice-purposes';

type Answer = (sql: string) => unknown[];

describe('SeedSaleInvoicePurposes20270102150000', () => {
  const run = async (direction: 'up' | 'down', answer: Answer) => {
    const query = jest.fn((sql: string, _params?: unknown[]) =>
      Promise.resolve(answer(sql)),
    );
    await new SeedSaleInvoicePurposes20270102150000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls;
  };

  beforeEach(() => jest.spyOn(console, 'log').mockImplementation());
  afterEach(() => jest.restoreAllMocks());

  it('thêm bốn mục đích, mỗi mục một quy tắc chép từ quy tắc mặc định', async () => {
    const calls = await run('up', (sql) =>
      sql.includes('RETURNING id') ? [{ id: 'rule' }] : [],
    );
    expect(calls).toHaveLength(SALE_PURPOSES.length * 3);
    expect(calls[2][1]).toEqual(['rule', '5113']);
  });

  it('quy tắc đã có hoặc thiếu tài khoản: không thêm vế nào', async () => {
    const calls = await run('up', () => []);
    expect(calls.some(([sql]) => sql.includes('_lines_finance'))).toBe(false);
  });

  it('gỡ: chỉ mục chưa gắn hóa đơn và quy tắc của đúng mục đó', async () => {
    const calls = await run('down', (sql) =>
      sql.includes('WITH gone') ? [{ code: 'SALE_GOODS' }] : [],
    );
    expect(calls[0][0]).toContain(
      'NOT EXISTS (SELECT 1 FROM "finance_invoices"',
    );
    expect(calls[1][1]?.[1]).toEqual(['SALE_GOODS']);
  });
});
