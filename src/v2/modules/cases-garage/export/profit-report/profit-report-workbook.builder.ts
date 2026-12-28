import * as ExcelJS from 'exceljs';
import { INSURANCE_SETTLEMENT_COMPANY as COMPANY } from '../repair-quote/insurance-settlement-company.config';
import {
  ALL,
  estimateRowHeight,
  grid,
  MONEY,
  setupQuotePage,
  type CellStyle,
} from '../repair-quote/repair-quote-sheet.helper';
import type { ProfitReportModel, ProfitTotals } from './profit-report.model';

const SHEET_NAME = 'Báo cáo lợi nhuận';
const FONT = 'Times New Roman';
const GROUP_FILL = 'FFCCCCCC';
/** Số 0 ở dòng chi tiết để trống như file mẫu. */
const MONEY_BLANK_ZERO = '#,##0;-#,##0;';
const COLUMNS: [header: string, width: number][] = [
  ['STT', 6],
  ['Ngày', 13],
  ['Mã vụ việc', 25],
  ['Tên khách hàng', 34],
  ['Tên vụ việc', 66],
  ['Doanh thu', 17],
  ['Chi phí', 17],
  ['Lãi gộp', 17],
];
const LABEL_SPAN = 5;

/** File "Báo cáo lợi nhuận chi tiết" theo mẫu 02-DTCP: tổng ở đầu và cuối, mỗi tháng một dòng tổng. */
export async function buildProfitReportWorkbook(
  model: ProfitReportModel,
  periodLabel: string,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ERP';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  setupQuotePage(
    sheet,
    COLUMNS.map(([, width]) => width),
  );
  sheet.pageSetup.orientation = 'landscape';
  const g = grid(sheet, FONT);
  const span = COLUMNS.length;
  let r = 1;

  g.put(r, 1, COMPANY.companyName, { bold: true, size: 18 }, span);
  g.height(r++, 26);
  for (const line of [...COMPANY.addressLines, `Hotline: ${COMPANY.phone}`]) {
    g.put(r, 1, line, { size: 14 }, span);
    g.height(r++, 20);
  }
  r += 1;
  const title: CellStyle = { bold: true, size: 14, align: 'center' };
  for (const line of ['Báo cáo lợi nhuận chi tiết', periodLabel]) {
    g.put(r, 1, line.toUpperCase(), title, span);
    g.height(r++, 22);
  }
  r += 1;

  const head: CellStyle = { bold: true, align: 'center', border: ALL };
  COLUMNS.forEach(([label], i) => g.put(r, i + 1, label, head));
  g.height(r, 22);
  sheet.pageSetup.printTitlesRow = `${r}:${r}`;
  sheet.views = [{ state: 'frozen', ySplit: r, showGridLines: false }];
  r += 1;

  const putTotals = (
    label: string,
    totals: ProfitTotals,
    align: 'left' | 'center',
  ) => {
    const style: CellStyle = { bold: true, border: ALL, fill: GROUP_FILL };
    g.put(r, 1, label, { ...style, align }, LABEL_SPAN);
    [totals.revenue, totals.cost, totals.profit].forEach((value, i) =>
      g.put(r, LABEL_SPAN + 1 + i, value, {
        ...style,
        align: 'right',
        numFmt: MONEY,
      }),
    );
    g.height(r++, 20);
  };

  const cell: CellStyle = { border: ALL, wrap: true };
  const center: CellStyle = { ...cell, align: 'center' };
  const money: CellStyle = {
    border: ALL,
    align: 'right',
    numFmt: MONEY_BLANK_ZERO,
  };
  let index = 0;
  putTotals('Tổng cộng', model.totals, 'center');
  for (const month of model.months) {
    putTotals(month.label, month.totals, 'left');
    for (const row of month.rows) {
      g.put(r, 1, ++index, center);
      g.put(r, 2, row.completedDate, { ...center, numFmt: 'dd-mm-yyyy' });
      g.put(r, 3, row.caseCode, cell);
      g.put(r, 4, row.customerName, cell);
      g.put(r, 5, row.caseName, cell);
      g.put(r, 6, row.revenue, money);
      g.put(r, 7, row.cost, money);
      g.put(r, 8, row.profit, money);
      g.height(r, estimateRowHeight(row.customerName, COLUMNS[3][1]));
      g.height(r++, estimateRowHeight(row.caseName, COLUMNS[4][1]));
    }
  }
  putTotals('Tổng cộng', model.totals, 'center');

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
