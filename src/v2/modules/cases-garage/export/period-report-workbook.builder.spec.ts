import * as ExcelJS from 'exceljs';
import { PERIOD_REPORT_SECTION_KEYS } from '../dto/period-report.types';
import {
  V2_CASE_PNL_SHEET,
  V2_DEBTS_SHEET,
  buildV2PeriodWorkbook,
  type V2PeriodWorkbookInput,
} from './period-report-workbook.builder';

async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb;
}

function baseInput(
  overrides: Partial<V2PeriodWorkbookInput> = {},
): V2PeriodWorkbookInput {
  return {
    sections: [...PERIOD_REPORT_SECTION_KEYS],
    from: '2026-12-01',
    to: '2026-12-31',
    asOfDate: new Date('2026-12-15T00:00:00Z'),
    pnlMonths: [],
    pnlPeriodSize: 1,
    vouchers: [],
    customerRows: [],
    supplierRows: [],
    customerSections: [],
    unifiedDebtRows: [
      {
        caseId: 'c1',
        customerGroup: 'Doanh nghiệp / Bảo hiểm',
        licensePlate: '51A-11111',
        chassisNumber: 'VIN123456',
        vehicleBrandName: 'Toyota',
        vehicleModelName: 'Camry',
        caseCode: 'PDV-001',
        customerName: 'Công ty A / Bảo hiểm B',
        supplierName: 'Phụ tùng X',
        receivableTotal: 5_000_000,
        receivablePaid: 5_000_000,
        receivableBalance: 0,
        recAging0_30: 0,
        recAging31_60: 0,
        recAging61_90: 0,
        recAgingOver90: 0,
        recMaxAgingDays: 0,
        payableTotal: 2_000_000,
        payablePaid: 500_000,
        payableBalance: 1_500_000,
        payAging0_30: 0,
        payAging31_60: 1_500_000,
        payAging61_90: 0,
        payAgingOver90: 0,
        payMaxAgingDays: 45,
        dueDate: '2026-10-30',
      },
    ],
    casePnlRows: [
      {
        caseId: 'c1',
        caseCode: 'PDV-001',
        licensePlate: '51A-11111',
        chassisNumber: 'VIN123456',
        vehicleBrandName: 'Toyota',
        vehicleModelName: 'Camry',
        customerName: 'Công ty A',
        customerGroup: 'Doanh nghiệp',
        classification: 'Sửa chữa chung',
        completedDate: '2026-12-10',
        supplierName: 'Phụ tùng X',
        serviceRevenue: 2_000_000,
        partsRevenue: 2_500_000,
        vatAmount: 500_000,
        revenue: 4_500_000,
        partsCost: 1_500_000,
        otherCost: 300_000,
        commissionAmount: 200_000,
        cost: 2_000_000,
        grossProfit: 2_500_000,
        marginRate: 0.5556,
        branchName: 'CN1',
        receivableTotal: 5_000_000,
        receivablePaid: 2_000_000,
        receivableBalance: 3_000_000,
        recAging0_30: 3_000_000,
        recAging31_60: 0,
        recAging61_90: 0,
        recAgingOver90: 0,
        recMaxAgingDays: 10,
        payableTotal: 2_000_000,
        payablePaid: 500_000,
        payableBalance: 1_500_000,
        payAging0_30: 0,
        payAging31_60: 1_500_000,
        payAging61_90: 0,
        payAgingOver90: 0,
        payMaxAgingDays: 45,
      },
    ],
    openCustomerRows: [],
    openSupplierRows: [],
    ...overrides,
  };
}

describe('buildV2PeriodWorkbook', () => {
  it('xuất đúng 5 sheet khớp 1-1 với 5 mục: Báo cáo, P&L, Chi tiết trong kỳ, Công nợ lũy kế, Thu chi', async () => {
    const wb = await loadWorkbook(await buildV2PeriodWorkbook(baseInput()));
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Báo cáo',
      'Báo cáo lợi nhuận',
      V2_CASE_PNL_SHEET,
      V2_DEBTS_SHEET,
      'Thu chi trong kỳ',
    ]);
  });

  it('sheet Công nợ gộp cả Phải thu, Phải trả, Tuổi nợ từng phiếu (kể cả phiếu đã thu đủ) và dùng Excel column grouping', async () => {
    const wb = await loadWorkbook(
      await buildV2PeriodWorkbook(baseInput({ sections: ['debts'] })),
    );
    const sheet = wb.getWorksheet(V2_DEBTS_SHEET)!;
    const headers = (sheet.getRow(4).values as unknown[]).slice(1);
    expect(headers).toContain('Phân loại KH');
    expect(headers).toContain('Biển số xe');
    expect(headers).toContain('Số phiếu');
    expect(headers).toContain('Phát sinh phải thu');
    expect(headers).toContain('Phát sinh phải trả');
    expect(headers).not.toContain('Nhà cung cấp');

    expect(headers).toContain('Số khung');
    expect(headers).toContain('Hãng xe');
    expect(headers).toContain('Dòng xe');
    expect(headers.indexOf('Biển số xe') + 1).toBe(headers.indexOf('Số khung'));
    expect(headers.indexOf('Số khung') + 1).toBe(headers.indexOf('Hãng xe'));
    expect(headers.indexOf('Hãng xe') + 1).toBe(headers.indexOf('Dòng xe'));

    // Thứ tự cột đồng bộ với Chi tiết trong kỳ: STT, Số phiếu, Biển số xe, Số khung, Hãng xe, Dòng xe, Khách hàng, Phân loại KH...
    expect(sheet.getRow(5).getCell(2).value).toBe('PDV-001');
    expect(sheet.getRow(5).getCell(4).value).toBe('VIN123456');
    expect(sheet.getRow(5).getCell(5).value).toBe('Toyota');
    expect(sheet.getRow(5).getCell(6).value).toBe('Camry');
    expect(sheet.getRow(5).getCell(8).value).toBe('Doanh nghiệp / Bảo hiểm');
    expect(
      (sheet.getRow(5).getCell(12).value as ExcelJS.CellFormulaValue).formula,
    ).toBe('J5-K5');
    expect(
      (sheet.getRow(5).getCell(20).value as ExcelJS.CellFormulaValue).formula,
    ).toBe('R5-S5');

    // Phải thu (Phát sinh, Đã thu -> Còn phải thu [0]) tách group riêng khỏi Tuổi nợ PT (PT 0-30..>90 -> Tuổi nợ PT [0]); tương tự Phải trả
    expect(sheet.properties.outlineLevelCol).toBe(1);
    expect(sheet.getColumn(10).outlineLevel).toBe(1); // Phát sinh phải thu
    expect(sheet.getColumn(11).outlineLevel).toBe(1); // Đã thu
    expect(sheet.getColumn(12).outlineLevel).toBe(0); // Còn phải thu (cột tổng kết group Phải thu)
    expect(sheet.getColumn(13).outlineLevel).toBe(1); // PT 0-30 ngày
    expect(sheet.getColumn(17).outlineLevel).toBe(0); // Tuổi nợ PT (ngày)
    expect(sheet.getColumn(18).outlineLevel).toBe(1); // Phát sinh phải trả
    expect(sheet.getColumn(19).outlineLevel).toBe(1); // Đã chi
    expect(sheet.getColumn(20).outlineLevel).toBe(0); // Còn phải trả (cột tổng kết group Phải trả)
    expect(sheet.getColumn(21).outlineLevel).toBe(1); // PTr 0-30 ngày
    expect(sheet.getColumn(25).outlineLevel).toBe(0); // Tuổi nợ PTr (ngày)

    // Màu phân biệt Phải thu (xanh lá) / Phải trả (hồng đỏ) và màu nền Tuổi nợ (> 0)
    expect(
      (sheet.getRow(5).getCell(10).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFECFDF5');
    expect(
      (sheet.getRow(5).getCell(12).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFD1FAE5');
    expect(
      (sheet.getRow(5).getCell(18).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFF1F2');
    expect(
      (sheet.getRow(5).getCell(20).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFE4E6');
    // PTr 31-60 ngày = 1_500_000 (> 0) có màu nền của aging31_60
    expect(
      (sheet.getRow(5).getCell(22).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFFBEB');
    expect(
      (sheet.getRow(4).getCell(13).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFD1FAE5');
  });

  it('sheet Chi tiết trong kỳ có Thuế GTGT + Phải thu ngay sau Doanh thu, Phải trả ngay sau Chi phí, công thức Excel và màu chuẩn', async () => {
    const wb = await loadWorkbook(
      await buildV2PeriodWorkbook(baseInput({ sections: ['casePnl'] })),
    );
    const sheet = wb.getWorksheet(V2_CASE_PNL_SHEET)!;
    const headers = (sheet.getRow(4).values as unknown[]).slice(1);
    expect(headers).not.toContain('Nhà cung cấp');
    expect(headers.indexOf('Biển số xe') + 1).toBe(headers.indexOf('Số khung'));
    expect(headers.indexOf('Số khung') + 1).toBe(headers.indexOf('Hãng xe'));
    expect(headers.indexOf('Hãng xe') + 1).toBe(headers.indexOf('Dòng xe'));
    expect(headers.indexOf('Tổng Doanh thu')).toBeLessThan(
      headers.indexOf('Thuế GTGT'),
    );
    expect(headers.indexOf('Thuế GTGT')).toBeLessThan(
      headers.indexOf('Phát sinh phải thu'),
    );
    expect(headers.indexOf('Tuổi nợ PT (ngày)')).toBeLessThan(
      headers.indexOf('Giá vốn Phụ tùng'),
    );
    expect(headers.indexOf('Tổng Chi phí')).toBeLessThan(
      headers.indexOf('Phát sinh phải trả'),
    );
    expect(headers.indexOf('Tuổi nợ PTr (ngày)')).toBeLessThan(
      headers.indexOf('Lợi nhuận gộp'),
    );

    expect(sheet.properties.outlineLevelCol).toBe(1);
    expect(sheet.getColumn(11).outlineLevel).toBe(1); // Doanh thu Công DV
    expect(sheet.getColumn(12).outlineLevel).toBe(1); // Doanh thu Phụ tùng
    expect(sheet.getColumn(13).outlineLevel).toBe(0); // Tổng Doanh thu
    expect(sheet.getColumn(14).outlineLevel).toBe(0); // Thuế GTGT
    expect(sheet.getColumn(15).outlineLevel).toBe(1); // Phát sinh phải thu
    expect(sheet.getColumn(16).outlineLevel).toBe(1); // Đã thu
    expect(sheet.getColumn(17).outlineLevel).toBe(0); // Còn phải thu (tách group riêng)
    expect(sheet.getColumn(18).outlineLevel).toBe(1); // PT 0-30 ngày
    expect(sheet.getColumn(22).outlineLevel).toBe(0); // Tuổi nợ PT (ngày)
    expect(sheet.getColumn(23).outlineLevel).toBe(1); // Giá vốn Phụ tùng
    expect(sheet.getColumn(26).outlineLevel).toBe(0); // Tổng Chi phí
    expect(sheet.getColumn(27).outlineLevel).toBe(1); // Phát sinh phải trả
    expect(sheet.getColumn(28).outlineLevel).toBe(1); // Đã chi
    expect(sheet.getColumn(29).outlineLevel).toBe(0); // Còn phải trả (tách group riêng)
    expect(sheet.getColumn(30).outlineLevel).toBe(1); // PTr 0-30 ngày

    // Công thức Còn phải thu và Còn phải trả
    expect(
      (sheet.getRow(5).getCell(17).value as ExcelJS.CellFormulaValue).formula,
    ).toBe('O5-P5');
    expect(
      (sheet.getRow(5).getCell(29).value as ExcelJS.CellFormulaValue).formula,
    ).toBe('AA5-AB5');

    // Màu nền xanh cho Doanh thu (Tổng đậm hơn), hồng đỏ cho Chi phí (Tổng đậm hơn)
    expect(
      (sheet.getRow(5).getCell(11).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFECFDF5');
    expect(
      (sheet.getRow(5).getCell(13).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFD1FAE5');
    expect(
      (sheet.getRow(5).getCell(23).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFF1F2');
    expect(
      (sheet.getRow(5).getCell(26).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFE4E6');
  });
});
