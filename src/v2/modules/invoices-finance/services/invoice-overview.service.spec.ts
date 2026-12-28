import type { DataSource } from 'typeorm';
import {
  INVOICE_OVERVIEW_MONTHS_SQL,
  INVOICE_OVERVIEW_PARTNERS_SQL,
  INVOICE_OVERVIEW_TOTALS_SQL,
} from '../helpers/invoice-overview.sql';
import { InvoiceOverviewService } from './invoice-overview.service';

const flow = (direction: string, preVat: number, vat = 0, count = 1) => ({
  direction,
  count,
  preVat,
  vat,
  total: preVat + vat,
});

function setup() {
  const query = jest.fn((sql: string, params: unknown[]) => {
    if (sql === INVOICE_OVERVIEW_TOTALS_SQL)
      return Promise.resolve(
        params[0] === '2026-12-01'
          ? [flow('OUT', 1000, 80, 4), flow('IN', 300, 24, 2)]
          : [flow('OUT', 500, 40)],
      );
    if (sql === INVOICE_OVERVIEW_MONTHS_SQL)
      return Promise.resolve([
        { month: '2026-12', ...flow('OUT', 1000, 80) },
        { month: '2026-12', ...flow('IN', 300, 24) },
      ]);
    return Promise.resolve([
      { direction: 'OUT', taxCode: '01', name: 'A', count: 3, amount: 700 },
      { direction: 'IN', taxCode: null, name: 'B', count: 2, amount: 300 },
    ]);
  });
  return {
    query,
    service: new InvoiceOverviewService({ query } as unknown as DataSource),
  };
}

describe('InvoiceOverviewService', () => {
  const period = {
    date_from: '2026-12-01',
    date_to: '2026-12-26',
    compare_from: '2026-11-01',
    compare_to: '2026-11-26',
  };

  it('OUT là bán ra, IN là mua vào ở cả tổng và từng tháng', async () => {
    const out = await setup().service.overview(period);
    expect(out.totals.out).toEqual({
      count: 4,
      preVat: 1000,
      vat: 80,
      total: 1080,
    });
    expect(out.totals.in.preVat).toBe(300);
    expect(out.months[11]).toMatchObject({
      month: '2026-12',
      out: { preVat: 1000 },
      in: { preVat: 300 },
    });
  });

  it('đủ 12 tháng, tháng không có hóa đơn là 0', async () => {
    const out = await setup().service.overview(period);
    expect(out.months).toHaveLength(12);
    expect(out.months[0]).toMatchObject({
      month: '2026-01',
      out: { count: 0, preVat: 0 },
    });
  });

  it('phần còn lại = tổng kỳ trừ đối tác trong danh sách', async () => {
    const out = await setup().service.overview(period);
    expect(out.customers).toMatchObject({ others: 300 });
    expect(out.customers.items[0]).toMatchObject({ name: 'A', amount: 700 });
    expect(out.suppliers.others).toBe(0);
  });

  it('không gửi kỳ so sánh thì compare = null và không truy vấn thêm', async () => {
    const { service, query } = setup();
    const out = await service.overview({
      date_from: '2026-12-01',
      date_to: '2026-12-26',
    });
    expect(out.compare).toBeNull();
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('chi nhánh đi vào mọi truy vấn', async () => {
    const { service, query } = setup();
    await service.overview(period, 'b-1');
    for (const [, params] of query.mock.calls) expect(params[2]).toBe('b-1');
    expect(query).toHaveBeenCalledWith(INVOICE_OVERVIEW_PARTNERS_SQL, [
      '2026-12-01',
      '2026-12-26',
      'b-1',
      5,
    ]);
  });
});
