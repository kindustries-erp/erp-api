import * as ExcelJS from 'exceljs';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { splitCost, splitRevenue } from '../rules/case-export.rules';
import type { CaseExportRow } from './case-export.types';
import { CASE_SHEET_DEFAULT_COLUMNS } from './cases-sheet.columns';
import { CASES_SHEET_NAME } from './cases-sheet.builder';
import { buildCaseWorkbook } from './case-workbook.builder';
import { PNL_SHEET_NAME } from './pnl-sheet.builder';
import { LINE_SHEET_NAMES } from './lines-sheet.builder';

const journal = [
  { TaiKhoanNoCode: '1541', ChiPhi: 300 },
  { TaiKhoanNoCode: '521', ChiPhi: 100 },
];
const line = (over: object) => ({
  productTypeCode: 'DV',
  unitName: 'Công',
  amountBeforeTax: 700,
  taxRate: 8,
  quantity: 1,
  partsCost: null,
  totalCost: null,
  ...over,
});

function row(item: object, lines: object[] = []): CaseExportRow {
  const base = {
    unassignedCommissionAmount: 0,
    id: 'c1',
    origin: CaseOrigin.KGARA_SYNC,
    accountKey: 'MAIN',
    caseCode: 'GR-1',
    licensePlate: '51A-1',
    customerCode: 'KH1',
    customerName: 'An',
    status: CaseStatus.COMPLETED,
    statusName: 'Hoàn tất',
    classification: null,
    category: null,
    ojHasInvoice: null,
    issuedAt: '2026-10-01T03:00:00.000Z',
    receivedAt: null,
    completedAt: '2026-10-05T20:00:00.000Z',
    // Phần khách + bảo hiểm cố ý không khớp tổng.
    insurerReceivableAmount: 200,
    customerReceivableAmount: 700,
    totalAmountWithTax: 1000,
    paidAmount: 1100,
    outstandingAmount: 0,
    overCollectedAmount: 100,
    paidOutAmount: 50,
    remainingPayable: 250,
    overPaidAmount: 0,
    vatAmount: 80,
    revenue: 1000,
    cost: 300,
    profit: 700,
    margin: 70,
    createdAt: '2026-10-01T03:00:00.000Z',
    updatedAt: '2026-10-01T03:00:00.000Z',
    ...item,
  } as unknown as CaseExportRow['item'];
  return {
    item: base,
    lines: lines as CaseExportRow['lines'],
    extra: {
      commissionSource: null,
      journalItems: journal,
      sourceNote: 'ghi chú KGara',
      dataAsOf: null,
      invoiceNos: '0001',
      expectedIn: 30,
      plannedOut: 40,
    },
    costSplit: splitCost(base.cost, journal),
    revenueSplit: splitRevenue(base.revenue, lines as never, journal),
  };
}

const unfinished = () =>
  row({
    id: 'c2',
    caseCode: 'GR-2',
    status: CaseStatus.IN_PROGRESS,
    completedAt: null,
    outstandingAmount: null,
    remainingPayable: null,
    overPaidAmount: null,
    revenue: null,
    cost: null,
    profit: null,
    margin: null,
  });

const meta = { byCurrentFilter: false, dateBasis: 'completion' as const };

async function open(
  rows: CaseExportRow[],
  selected?: string[],
  byCurrentFilter = false,
) {
  const buffer = await buildCaseWorkbook(
    rows,
    { ...meta, byCurrentFilter },
    selected,
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  return wb;
}

/** Giá trị ô ở dòng `rowNo` theo tiêu đề cột. */
function cell(sheet: ExcelJS.Worksheet, header: string, rowNo: number) {
  const headers = (sheet.getRow(4).values as unknown[]).map(String);
  const col = headers.indexOf(header);
  expect(col).toBeGreaterThan(0);
  return sheet.getRow(rowNo).getCell(col).value;
}

describe('buildCaseWorkbook', () => {
  it('các sheet theo thứ tự; sheet chi tiết chỉ tạo khi có dòng', async () => {
    const wb = await open([
      row({}, [line({}), line({ unitName: 'Cái', productTypeCode: 'PT' })]),
      row({ id: 'c3', accountKey: 'OJ' }, [line({ unitName: 'Cái' })]),
    ]);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Dashboard',
      CASES_SHEET_NAME,
      PNL_SHEET_NAME,
      LINE_SHEET_NAMES.main,
      LINE_SHEET_NAMES.mainLabor,
      LINE_SHEET_NAMES.oj,
    ]);
  });

  it('bảng kê ghi nguyên số v2, không cộng lại phải thu, có tài khoản và thu dư', async () => {
    const sheet = (await open([row({})])).getWorksheet(CASES_SHEET_NAME)!;
    const value = (h: string) => cell(sheet, h, 5);
    expect(value('Tài khoản KGara')).toBe('MAIN');
    expect(value('Phải thu (VNĐ)')).toBe(1000);
    expect(value('Còn lại phải thu (VNĐ)')).toBe(0);
    expect(value('Thu dư (VNĐ)')).toBe(100);
    expect(value('Chi phí phụ tùng (VNĐ)')).toBe(300);
    // Chiết khấu TK521 không nằm trong chi phí.
    expect(value('Chênh lệch sổ (VNĐ)')).toBe(100 - 100);
    expect(value('Còn lại phải trả (VNĐ)')).toBe(250);
    expect(value('Biên LN (%)')).toBe(0.7);
    expect(value('Dự thu (VNĐ)')).toBe(30);
    expect(value('Ghi chú thu')).toBe('ghi chú KGara');
    // 20:00 UTC là ngày hôm sau theo giờ Việt Nam.
    expect((value('Ngày hoàn thành') as Date).toISOString()).toBe(
      '2026-10-06T00:00:00.000Z',
    );
  });

  it('phiếu chưa hoàn thành để trống tiền chưa ghi nhận; dòng tổng chỉ cộng ô có số', async () => {
    const sheet = (await open([row({}), unfinished()])).getWorksheet(
      CASES_SHEET_NAME,
    )!;
    for (const header of [
      'Doanh thu (VNĐ)',
      'Chi phí / Giá vốn (VNĐ)',
      'Còn lại phải thu (VNĐ)',
      'Chi phí phụ tùng (VNĐ)',
      'Biên LN (%)',
    ]) {
      expect(cell(sheet, header, 6)).toBeNull();
    }
    expect(cell(sheet, 'Doanh thu (VNĐ)', 1)).toMatchObject({ result: 1000 });
    expect(cell(sheet, 'Phải thu (VNĐ)', 2)).toMatchObject({
      result: 2000,
      formula: expect.stringMatching(/^SUBTOTAL\(9,[A-Z]+5:[A-Z]+6\)$/),
    });
    expect(cell(sheet, 'Biên LN (%)', 1)).toMatchObject({ result: 0.7 });
  });

  it('sheet lãi lỗ: dịch vụ + phụ tùng − chiết khấu + chênh lệch = doanh thu', async () => {
    const sheet = (
      await open([row({}, [line({}), line({ productTypeCode: 'PT' })])])
    ).getWorksheet(PNL_SHEET_NAME)!;
    const n = (h: string) => cell(sheet, h, 5) as number;
    expect(
      n('Doanh thu dịch vụ (VNĐ)') +
        n('Doanh thu phụ tùng (VNĐ)') -
        n('Chiết khấu (VNĐ)') +
        n('Chênh lệch doanh thu (VNĐ)'),
    ).toBe(n('Doanh thu (VNĐ)'));
  });

  it('chọn cột: chỉ xuất cột được chọn theo thứ tự gốc, file vẫn mở được', async () => {
    const sheet = (
      await open([row({})], ['chassisNumber', 'caseCode', 'revenue'])
    ).getWorksheet(CASES_SHEET_NAME)!;
    expect((sheet.getRow(4).values as unknown[]).slice(1)).toEqual([
      'Số phiếu',
      'Doanh thu (VNĐ)',
      'Số khung',
    ]);
  });

  it('không có phiếu nào vẫn ra file đủ sheet chính', async () => {
    const wb = await open([]);
    expect(wb.worksheets).toHaveLength(4);
  });

  it('3 loại hoa hồng: cột chi phí cộng đúng chi phí, BH + KH + chưa phân bên = phải thu', () => {
    const base = row({
      cost: 890,
      customerReceivableAmount: 100,
      insurerReceivableAmount: 810,
      unassignedCommissionAmount: 90,
    });
    const r = {
      ...base,
      costSplit: splitCost(
        890,
        [
          { TaiKhoanNoCode: '1541', ChiPhi: 300 },
          { TaiKhoanNoCode: '1543', ChiPhi: 500 },
        ],
        90,
        { assessor: 200, broker: 300 },
      ),
    };
    const value = (key: string) =>
      Number(
        CASE_SHEET_DEFAULT_COLUMNS.find((c) => c.key === key)!.value(r, 0),
      );
    const total = (keys: string[]) => keys.reduce((s, k) => s + value(k), 0);

    expect(value('costBrokerCommission')).toBe(300);
    expect(value('costAssessorCommission')).toBe(200);
    expect(value('costGeneralCommission')).toBe(90);
    expect(value('costCommission')).toBe(0);
    expect(
      total([
        'costParts',
        'costOutsource',
        'costBrokerCommission',
        'costAssessorCommission',
        'costCommission',
        'costGeneralCommission',
        'costOther',
        'costUnreconciled',
      ]),
    ).toBe(value('cost'));
    expect(
      total([
        'insurerReceivableAmount',
        'customerReceivableAmount',
        'unassignedCommissionAmount',
      ]),
    ).toBe(value('totalAmountWithTax'));
  });

  it('khóa cột không trùng', () => {
    const keys = CASE_SHEET_DEFAULT_COLUMNS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  describe('phiếu hủy khi xuất theo bộ lọc', () => {
    const cancelled = (lines: object[] = []) =>
      row({ id: 'c9', caseCode: 'GR-9', status: CaseStatus.CANCELLED }, lines);
    const REVENUE = 'Doanh thu (VNĐ)';

    it('nằm cuối, dưới dòng nhãn, ngoài vùng cộng ở mọi sheet', async () => {
      const wb = await open(
        [cancelled([line({})]), row({}, [line({})])],
        undefined,
        true,
      );
      for (const name of [CASES_SHEET_NAME, PNL_SHEET_NAME]) {
        const sheet = wb.getWorksheet(name)!;
        expect(cell(sheet, REVENUE, 1)).toMatchObject({
          result: 1000,
          formula: expect.stringMatching(/^SUM\([A-Z]+5:[A-Z]+5\)$/),
        });
        expect(sheet.getRow(6).values).toContain(
          'Phiếu hủy (không tính vào tổng)',
        );
        expect(sheet.getRow(5).values).toContain('GR-1');
        expect(sheet.getRow(7).values).toContain('GR-9');
      }
      const lines = wb.getWorksheet(LINE_SHEET_NAMES.mainLabor)!;
      expect(cell(lines, 'Thành tiền trước thuế (VNĐ)', 1)).toMatchObject({
        result: 700,
      });
    });

    it('chỉ có phiếu hủy thì tổng bằng 0', async () => {
      const sheet = (await open([cancelled()], undefined, true)).getWorksheet(
        CASES_SHEET_NAME,
      )!;
      // ExcelJS không ghi kết quả 0; vùng cộng chỉ gồm dòng 5 để trống nên tổng là 0.
      const total = cell(sheet, REVENUE, 1) as {
        formula: string;
        result?: number;
      };
      expect(total.formula).toMatch(/^SUM\([A-Z]+5:[A-Z]+5\)$/);
      expect(total.result ?? 0).toBe(0);
      expect(cell(sheet, REVENUE, 5)).toBeNull();
      expect(sheet.getRow(7).values).toContain('GR-9');
    });

    it('xuất theo kỳ giữ cách cộng cũ', async () => {
      const sheet = (await open([row({}), cancelled()])).getWorksheet(
        CASES_SHEET_NAME,
      )!;
      expect(cell(sheet, REVENUE, 1)).toMatchObject({ result: 2000 });
    });
  });
});
