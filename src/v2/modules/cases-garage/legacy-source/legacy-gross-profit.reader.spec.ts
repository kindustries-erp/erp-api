import { readLegacyGrossProfit } from './legacy-gross-profit.reader';

const make = () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([{ revenue: '1', cnt: 1 }])
    .mockResolvedValueOnce([{ id: 'g1' }]);
  return { query, ds: { query } as never };
};

describe('readLegacyGrossProfit', () => {
  it('trả dòng tổng và dòng chi tiết theo đúng thứ tự', async () => {
    const { ds } = make();
    await expect(readLegacyGrossProfit(ds, {}, 1, 20)).resolves.toEqual({
      totals: [{ revenue: '1', cnt: 1 }],
      rows: [{ id: 'g1' }],
    });
  });

  it('giá trị lọc đi bằng tham số, đánh số đúng thứ tự, không nối vào SQL', async () => {
    const { ds, query } = make();
    await readLegacyGrossProfit(
      ds,
      { branchId: "b' OR 1=1", from: '2026-01-01', to: '2026-01-31' },
      1,
      20,
    );
    for (const [sql, params] of query.mock.calls as [string, unknown[]][]) {
      expect(params).toEqual(["b' OR 1=1", '2026-01-01', '2026-01-31']);
      expect(sql).toContain('c.branch_id = $1');
      expect(sql).toContain('gp.report_from >= $2');
      expect(sql).toContain('gp.report_to <= $3');
      expect(sql).not.toContain('OR 1=1');
    }
  });

  it('chỉ lọc theo ngày kết thúc thì tham số bắt đầu từ $1', async () => {
    const { ds, query } = make();
    await readLegacyGrossProfit(ds, { to: '2026-01-31' }, 1, 20);
    expect(query.mock.calls[0][0]).toContain('gp.report_to <= $1');
    expect(query.mock.calls[0][1]).toEqual(['2026-01-31']);
  });

  it('phân trang chỉ áp cho dòng chi tiết, không áp cho dòng tổng', async () => {
    const { ds, query } = make();
    await readLegacyGrossProfit(ds, {}, 3, 50);
    const [totalsSql] = query.mock.calls[0] as [string];
    const [rowsSql] = query.mock.calls[1] as [string];
    expect(rowsSql).toContain('LIMIT 50 OFFSET 100');
    expect(totalsSql).not.toContain('OFFSET');
  });

  it('dòng còn vụ việc lấy số v2 đã lưu; dòng mồ côi lấy sổ trừ chiết khấu', async () => {
    const { ds, query } = make();
    await readLegacyGrossProfit(ds, {}, 1, 20);
    for (const [sql] of query.mock.calls as [string][]) {
      expect(sql).toContain(
        'CASE WHEN c.id IS NULL THEN gp.doanh_thu - d.amount ELSE c.revenue END',
      );
      expect(sql).toContain(
        'CASE WHEN c.id IS NULL THEN gp.chi_phi - d.amount ELSE c.cost END',
      );
      expect(sql).toContain(
        'CASE WHEN c.id IS NULL THEN gp.loi_nhuan ELSE c.profit END',
      );
    }
  });
});
