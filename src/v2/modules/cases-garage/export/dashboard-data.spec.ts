import {
  bucketOf,
  buildSeries,
  chooseBucketUnit,
  rankByRevenue,
  spanInDays,
  toDashboardRow,
  type DashboardRow,
} from './dashboard-data';

const exportRow = (item: object) =>
  toDashboardRow(
    {
      item: {
        id: 'c1',
        accountKey: 'MAIN',
        customerCode: 'KH1',
        customerName: 'An',
        classification: null,
        issuedAt: '2026-09-30T01:00:00.000Z',
        receivedAt: null,
        completedAt: '2026-10-31T20:00:00.000Z',
        revenue: 100,
        paidOutAmount: 0,
        ...item,
      },
      extra: { expectedIn: 0, plannedOut: 0 },
    } as never,
    'completion',
  );

describe('dashboard-data', () => {
  it('xếp kỳ theo giờ Việt Nam', () => {
    expect(bucketOf(exportRow({}).date as Date, 'month').key).toBe('2026-11');
  });

  it('chưa hoàn thành thì lùi về ngày tiếp nhận rồi ngày phát sinh', () => {
    expect(exportRow({ completedAt: null }).date?.getUTCMonth()).toBe(8);
  });

  it('cùng mã khách ở hai tài khoản là hai khách; không có mã thì không gộp', () => {
    const rows: DashboardRow[] = [
      exportRow({}),
      exportRow({ accountKey: 'OJ', customerName: 'Bình' }),
      exportRow({ id: 'c3', customerCode: ' ' }),
      exportRow({ id: 'c4', customerCode: null }),
    ];
    const ranked = rankByRevenue(
      rows,
      (r) => r.customerKey,
      (r) => r.customerLabel,
    );
    expect(ranked).toHaveLength(4);
    expect(ranked.map((r) => r.label)).toContain('Bình · OJ');
  });

  it('đơn vị kỳ theo độ dài khoảng, tuần ISO qua năm', () => {
    expect(spanInDays('2026-10-01', '2026-10-31', [])).toBe(31);
    expect(spanInDays(undefined, undefined, [])).toBe(0);
    expect([31, 32, 121].map(chooseBucketUnit)).toEqual([
      'day',
      'week',
      'month',
    ]);
    expect(bucketOf(new Date('2027-01-01T00:00:00Z'), 'week').key).toBe(
      '2026-W53',
    );
  });

  it('series tăng dần và cộng dồn theo kỳ', () => {
    const series = buildSeries(
      [
        exportRow({}),
        exportRow({ completedAt: '2026-09-01T03:00:00Z' }),
        exportRow({}),
      ],
      'month',
    );
    expect(series.map((p) => [p.label, p.revenue])).toEqual([
      ['09/2026', 100],
      ['11/2026', 200],
    ]);
  });
});
