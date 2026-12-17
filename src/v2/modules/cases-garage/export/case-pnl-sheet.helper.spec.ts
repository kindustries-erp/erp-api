import * as ExcelJS from 'exceljs';

import type { PeriodCasePnlRow } from '../dto/period-report.types';
import {
  addCasePnlSums,
  applyCasePnlSheetLayout,
  casePnlCellValues,
  casePnlColumnLetter,
  createCasePnlSums,
  styleCasePnlCells,
} from './case-pnl-sheet.helper';
import { initSheetStructure } from './excel/excel-layout.helper';
import { CASE_PNL_COLUMNS } from './period-report-workbook.columns';

const row = {
  caseId: 'c1',
  caseCode: 'GR-PDV2612-0001',
  licensePlate: '51A-11111',
  customerName: 'Khách A',
  customerGroup: '',
  classification: 'Khác',
  completedDate: '2026-12-10',
  serviceRevenue: 100,
  partsRevenue: 50,
  revenue: 150,
  partsCost: 30,
  otherCost: 10,
  commissionAmount: 0,
  cost: 40,
  grossProfit: 110,
  marginRate: 0.7333,
  receivableTotal: 162,
  receivablePaid: 62,
  receivableBalance: 100,
  branchName: 'CN1',
} as unknown as PeriodCasePnlRow;

/** Cột xếp khác báo cáo kỳ: thêm 2 cột ở đầu để chắc công thức theo chữ cột của sheet. */
const SHIFTED = [
  { header: 'A', key: 'extraA', width: 5 },
  { header: 'B', key: 'extraB', width: 5 },
  ...CASE_PNL_COLUMNS,
];

describe('case-pnl-sheet.helper', () => {
  it('công thức theo chữ cột của sheet đang dựng', () => {
    const letter = casePnlColumnLetter(SHIFTED);
    const values = casePnlCellValues(row, 7, letter);
    const rev = letter('revenue');
    expect(values.revenue).toEqual({
      formula: `${letter('serviceRevenue')}7+${letter('partsRevenue')}7`,
      result: 150,
    });
    expect((values.grossProfit as ExcelJS.CellFormulaValue).formula).toBe(
      `${rev}7-${letter('cost')}7`,
    );
    expect(values.customerGroup).toBe('—');
    expect(values.completedDate).toBe('10/12/2026');
  });

  it('cộng tổng và tính biên LN ở dòng SUM', () => {
    const sums = createCasePnlSums();
    addCasePnlSums(sums, row);
    addCasePnlSums(sums, row);
    expect(sums.revenue).toBe(300);
    expect(sums.grossProfit).toBe(220);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('x');
    initSheetStructure(ws, SHIFTED);
    const letter = casePnlColumnLetter(SHIFTED);
    const excelRow = ws.addRow(casePnlCellValues(row, 5, letter));
    styleCasePnlCells(excelRow, SHIFTED, row.marginRate);
    applyCasePnlSheetLayout(ws, SHIFTED, 3, sums, {
      fill: {
        palette: { header: 'FFB45309', summary: 'FFFEF3C7', body: 'FFFFFBEB' },
        keys: ['extraA'],
      },
    });

    const revCol = letter('revenue');
    expect(ws.getCell(`${revCol}1`).value).toMatchObject({
      formula: `SUM(${revCol}5:${revCol}5)`,
    });
    expect(ws.getCell(`${revCol}4`).value).toBe('Tổng Doanh thu');
    expect(sums.marginRate).toBeCloseTo(220 / 300);
    expect((ws.getCell('A4').fill as ExcelJS.FillPattern).fgColor?.argb).toBe(
      'FFB45309',
    );
    expect(ws.getColumn(letter('serviceRevenue')).outlineLevel).toBe(1);
    expect(ws.getCell(`${revCol}5`).font?.bold).toBe(true);
  });

  it('onlyKeys: chỉ style các cột được chọn', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('x');
    initSheetStructure(ws, SHIFTED);
    const excelRow = ws.addRow({ extraA: 'giữ nguyên' });
    styleCasePnlCells(excelRow, SHIFTED, 0.1, new Set(['revenue']));
    expect(excelRow.getCell(1).border).toBeUndefined();
    const letter = casePnlColumnLetter(SHIFTED);
    expect(ws.getCell(`${letter('revenue')}5`).font?.bold).toBe(true);
    expect(ws.getCell(`${letter('marginRate')}5`).numFmt).toBeUndefined();
  });
});
