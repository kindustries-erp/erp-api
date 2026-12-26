import { AssetReportService } from './asset-report.service';
import {
  ASSET_EXPENSE_SQL,
  ASSET_LEDGER_SQL,
  ASSET_REPORT_SQL,
} from '../helpers/asset-report.sql';

const setup = () => {
  const query = jest.fn((sql: string, _params?: unknown[]) =>
    Promise.resolve(
      sql === ASSET_EXPENSE_SQL
        ? [{ branchId: 'dt', amount: 300_000 }]
        : sql.includes('FROM branches_management') && !sql.includes('$1')
          ? [{ id: 'dt', name: 'Đào Trí' }]
          : [],
    ),
  );
  const paramsOf = (sql: string) =>
    query.mock.calls.find(([text]) => text === sql)?.[1];
  return {
    query,
    paramsOf,
    service: new AssetReportService({ query } as never),
  };
};

describe('AssetReportService', () => {
  it('từ tháng sau tới tháng thì từ chối, không đọc dữ liệu', async () => {
    const t = setup();
    await expect(t.service.report('2027-03', '2027-02')).rejects.toThrow(
      'Từ tháng phải trước tới tháng',
    );
    expect(t.query).not.toHaveBeenCalled();
  });

  it('lấy trọn tháng cuối và truyền chi nhánh cho cả ba bảng', async () => {
    const t = setup();
    await t.service.report('2027-01', '2027-02', 'dt');
    expect(t.paramsOf(ASSET_REPORT_SQL)).toEqual([
      '2027-01-01',
      '2027-02-28',
      'dt',
    ]);
    expect(t.paramsOf(ASSET_LEDGER_SQL)).toEqual(['2027-02-28', 'dt']);
    expect(t.paramsOf(ASSET_EXPENSE_SQL)).toEqual([
      '2027-01-01',
      '2027-02-01',
      'dt',
    ]);
  });

  it('không chọn chi nhánh thì xem tổng, chi phí có tên chi nhánh', async () => {
    const t = setup();
    const res = await t.service.report('2027-01', '2027-01');
    expect(t.paramsOf(ASSET_LEDGER_SQL)).toEqual(['2027-01-31', null]);
    expect(res.expenses[0]).toMatchObject({
      branchName: 'Đào Trí',
      amount: 300_000,
    });
    expect(res.rows).toEqual([]);
  });
});
