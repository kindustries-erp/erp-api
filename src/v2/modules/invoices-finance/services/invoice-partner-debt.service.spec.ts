import type { DataSource } from 'typeorm';

import { InvoicePartnerDebtService } from './invoice-partner-debt.service';

describe('InvoicePartnerDebtService', () => {
  it('lọc theo chiều và MST, bỏ cấn trừ đã đảo, đổi chuỗi số từ DB', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('AS today')) return [{ today: '2026-12-19' }];
      if (sql.includes('AS month'))
        return [{ invoice_id: 'a', month: '2026-12', amount: '40.50' }];
      return [
        {
          id: 'a',
          date: '2026-12-01',
          total: '100.50',
          status: 1,
          adjustment: '0',
          linked: false,
        },
      ];
    });
    const service = new InvoicePartnerDebtService({
      query,
    } as unknown as DataSource);
    const result = await service.analyze({
      direction: 'OUT',
      partner_tax_code: ' 0300000001 ',
    });
    expect(result.totals).toMatchObject({
      invoiced: 100.5,
      collected: 40.5,
      remaining: 60,
    });
    const calls = query.mock.calls as unknown as [string, unknown[]?][];
    const cash = calls.find(([sql]) => sql.includes('AS month'))!;
    expect(cash[0]).toContain('COALESCE(k.original_invoice_id, f.target_id)');
    expect(cash[0]).toContain('f.reversed_at IS NULL');
    expect(cash[0]).toContain('f.reversal_of_id IS NULL');
    expect(cash[0]).toContain('v.trans_date');
    const today = calls.find(([sql]) => sql.includes('AS today'))!;
    expect(today[0]).toContain('Asia/Ho_Chi_Minh');
    expect(cash[1]).toEqual(['OUT', '0300000001', null]);
  });

  it('khóa chi nhánh thì chỉ tính hóa đơn của chi nhánh đó', async () => {
    const query = jest
      .fn()
      .mockImplementation((sql: string) =>
        Promise.resolve(sql.includes('today') ? [{ today: '2026-12-24' }] : []),
      );
    const service = new InvoicePartnerDebtService({ query } as never);
    await service.analyze(
      { direction: 'IN', partner_tax_code: '0300000001' } as never,
      'b-dt',
    );
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('$3::uuid = ANY(e.branch_ids)');
    expect(params).toEqual(['IN', '0300000001', 'b-dt']);
  });
});
