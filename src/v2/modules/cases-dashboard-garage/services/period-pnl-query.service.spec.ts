import type { PeriodOpexSummary } from '../dto/period-report.types';
import { PeriodPnlQueryService } from './period-pnl-query.service';

const empty = { total: 0, items: [] };
const opexOf = (opexTotal: number): PeriodOpexSummary => ({
  directCost: empty,
  selling: empty,
  opex: { total: opexTotal, items: [] },
  financial: empty,
  commission: empty,
});

function setup(raw: unknown[]) {
  const dataSource = { query: jest.fn().mockResolvedValue(raw) };
  const opex = {
    forMonth: jest.fn((m: { month: number }) =>
      Promise.resolve(opexOf(m.month)),
    ),
  };
  return {
    service: new PeriodPnlQueryService(dataSource as never, opex as never),
    dataSource,
    opex,
  };
}

describe('PeriodPnlQueryService', () => {
  it('một truy vấn cho cả cửa sổ, cận theo đầu tháng giờ VN, qua năm', async () => {
    const t = setup([]);
    await t.service.loadMonthly({ year: 2026, month: 12 }, 3);
    const [sql, params] = t.dataSource.query.mock.calls[0] as [string, Date[]];
    expect(t.dataSource.query).toHaveBeenCalledTimes(1);
    expect(params.map((d) => d.toISOString())).toEqual([
      '2026-09-30T17:00:00.000Z',
      '2026-12-31T17:00:00.000Z',
    ]);
    expect(sql).toContain("AT TIME ZONE 'Asia/Ho_Chi_Minh'");
    expect(sql).toContain("c.status <> 'CANCELLED'");
    expect(sql).toContain('c.exclude_from_reports = false');
    expect(sql).not.toContain('branch_id');
  });

  it('ghép phiếu theo tháng với chi phí nhập tay V1; tháng không có phiếu ra số 0', async () => {
    const t = setup([
      {
        ym: '2026-11',
        case_count: 3,
        revenue: '1000',
        cogs: '600',
        kyGui_count: 1,
        kyGui_revenue: '400',
        kyGui_cogs: '200',
        suaChuaChung_count: 1,
        suaChuaChung_revenue: '300',
        suaChuaChung_cogs: '200',
        oj_count: 0,
        oj_revenue: '0',
        oj_cogs: '0',
      },
    ]);
    const rows = await t.service.loadMonthly({ year: 2026, month: 11 }, 4);
    expect(rows.map((r) => `${r.year}-${r.month}`)).toEqual([
      '2026-8',
      '2026-9',
      '2026-10',
      '2026-11',
    ]);
    expect(t.opex.forMonth).toHaveBeenCalledTimes(4);
    expect(rows[3]).toMatchObject({
      revenue: 1000,
      cogsDirect: 600,
      grossProfit: 400,
      opexTotal: 11,
      netBeforeCommission: 389,
    });
    expect(rows[3].revenueSegments.map((s) => s.caseCount)).toEqual([
      1, 1, 0, 1,
    ]);
    expect(rows[0]).toMatchObject({ revenue: 0, grossProfit: 0, opexTotal: 8 });
  });
});
