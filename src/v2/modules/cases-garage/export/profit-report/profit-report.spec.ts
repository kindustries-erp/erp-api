import * as ExcelJS from 'exceljs';
import { CaseProfitReportExportService } from '../../services/case-profit-report-export.service';
import {
  buildProfitReportModel,
  profitPeriodLabel,
} from './profit-report.model';

const item = (over: Record<string, unknown> = {}) =>
  ({
    accountKey: 'MAIN',
    caseCode: 'GR-1',
    classification: null,
    completedAt: '2026-12-01T03:00:00.000Z',
    issuedAt: '2026-11-25T03:00:00.000Z',
    customerName: 'Khách A',
    voucherCustomerName: null,
    excludeFromReports: false,
    licensePlate: '51B79239',
    vehicleModelName: 'C200',
    revenue: 2000,
    cost: 1750,
    profit: 250,
    discountAmount: null,
    preTaxAmount: 2000,
    ...over,
  }) as never;

describe('buildProfitReportModel', () => {
  it('bỏ phiếu OJ (tài khoản và phân loại), phiếu loại khỏi báo cáo', () => {
    const model = buildProfitReportModel([
      item(),
      item({ accountKey: 'OJ' }),
      item({ classification: 'OJ' }),
      item({ classification: 'OJ_NGOAI' }),
      item({ excludeFromReports: true }),
    ]);
    expect(model.caseCount).toBe(1);
    expect(model.totals).toEqual({ revenue: 2000, cost: 1750, profit: 250 });
  });

  it('doanh thu đã trừ chiết khấu: cộng chiết khấu vào doanh thu và chi phí, lãi gộp giữ nguyên', () => {
    const model = buildProfitReportModel([
      item({
        revenue: 4320000,
        cost: 450000,
        profit: 3870000,
        discountAmount: 1080000,
        preTaxAmount: 4320000,
      }),
    ]);
    expect(model.totals).toEqual({
      revenue: 5400000,
      cost: 1530000,
      profit: 3870000,
    });
  });

  it('doanh thu chưa trừ chiết khấu: chi phí đã gồm chiết khấu nên không cộng lần hai', () => {
    const model = buildProfitReportModel([
      item({
        revenue: 12509000,
        cost: 1250900,
        profit: 11258100,
        discountAmount: 1250900,
        preTaxAmount: 11258100,
      }),
    ]);
    expect(model.totals).toEqual({
      revenue: 12509000,
      cost: 1250900,
      profit: 11258100,
    });
  });

  it('gom tháng theo giờ Việt Nam', () => {
    const model = buildProfitReportModel([
      item({ completedAt: '2026-11-30T16:59:00.000Z' }),
      item({ completedAt: '2026-11-30T17:00:00.000Z', revenue: 5, cost: null }),
    ]);
    expect(model.months.map((m) => [m.label, m.totals.revenue])).toEqual([
      ['11/2026', 2000],
      ['12/2026', 5],
    ]);
    expect(model.totals.cost).toBe(1750);
  });

  it('tên khách ưu tiên tên trên chứng từ; tên vụ việc bỏ phần thiếu', () => {
    const [month] = buildProfitReportModel([
      item({ voucherCustomerName: 'Khách B' }),
      item({ vehicleModelName: null }),
    ]).months;
    expect(month.rows[0].customerName).toBe('Khách B');
    expect(month.rows[0].caseName).toBe(
      'Biển số: 51B79239 Xe C200 Ngày dịch vụ: 25-11-2026',
    );
    expect(month.rows[1].caseName).toBe(
      'Biển số: 51B79239 Ngày dịch vụ: 25-11-2026',
    );
  });
});

describe('profitPeriodLabel', () => {
  it.each([
    ['2026-12-01', '2026-12-31', 'Tháng 12/2026'],
    ['2028-02-01', '2028-02-29', 'Tháng 02/2028'],
    ['2026-12-01', '2026-12-15', 'Từ ngày 01/12/2026 đến ngày 15/12/2026'],
    ['2026-10-01', '2026-12-31', 'Từ ngày 01/10/2026 đến ngày 31/12/2026'],
    [undefined, undefined, 'Tất cả các kỳ'],
  ])('%s đến %s', (from, to, label) => {
    expect(profitPeriodLabel(from, to)).toBe(label);
  });
});

describe('CaseProfitReportExportService', () => {
  async function build(items: never[]) {
    const findAll = jest.fn().mockResolvedValue({ items, lines: new Map() });
    const out = await new CaseProfitReportExportService({
      findAll,
    } as never).build('B1', { date_from: '2026-11-01', date_to: '2026-12-31' });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(out.buffer as never);
    const rows: ExcelJS.CellValue[][] = [];
    workbook.worksheets[0].eachRow((row) =>
      rows.push((row.values as ExcelJS.CellValue[]).slice(1)),
    );
    return { findAll, out, rows };
  }

  it('lọc phiếu Hoàn thành theo ngày hoàn thành, không lấy tài khoản OJ', async () => {
    const { findAll } = await build([]);
    expect(findAll).toHaveBeenCalledWith({
      branchId: 'B1',
      caseSource: 'REGULAR',
      sort: 'completedAt,caseCode',
      column_filters: '{"status":["COMPLETED"]}',
      date_ranges: '{"completedAt":{"from":"2026-11-01","to":"2026-12-31"}}',
    });
  });

  it('bố cục: tiêu đề cột, tổng đầu, tổng tháng, chi tiết, tổng cuối', async () => {
    const { rows, out } = await build([
      item({ completedAt: '2026-11-05T03:00:00.000Z' }),
      item({ caseCode: 'GR-2', revenue: 100, cost: 0, profit: 100 }),
    ]);
    expect(out.caseCount).toBe(2);
    const head = rows.findIndex((r) => r[0] === 'STT');
    expect(rows[head]).toEqual([
      'STT',
      'Ngày',
      'Mã vụ việc',
      'Tên khách hàng',
      'Tên vụ việc',
      'Doanh thu',
      'Chi phí',
      'Lãi gộp',
    ]);
    const body = rows.slice(head + 1);
    expect(body.map((r) => [r[0], ...r.slice(5)])).toEqual([
      ['Tổng cộng', 2100, 1750, 350],
      ['11/2026', 2000, 1750, 250],
      [1, 2000, 1750, 250],
      ['12/2026', 100, 0, 100],
      [2, 100, 0, 100],
      ['Tổng cộng', 2100, 1750, 350],
    ]);
    expect(body[2][1]).toEqual(new Date('2026-11-05T00:00:00.000Z'));
  });
});
