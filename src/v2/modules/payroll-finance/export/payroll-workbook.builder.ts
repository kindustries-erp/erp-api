import * as ExcelJS from 'exceljs';
import { ITEM_KINDS, type ItemKind } from '@/v2/core/engines/payroll';
import { viMonth } from '../helpers/payroll-period.helper';
import { ITEM_LABEL } from '../import/payroll-import.helper';
import type { PayrollLine, PayrollSheet } from '../payroll.types';

interface Column {
  header: string;
  width: number;
  money?: boolean;
  value: (line: PayrollLine, index: number) => string | number;
}

const MONEY_FMT = '#,##0;[Red]-#,##0';
const HEADER_ROW = 4;

const itemOf = (line: PayrollLine, kind: ItemKind) =>
  line.items.find((i) => i.kind === kind)?.amount ?? 0;
const money = (
  header: string,
  value: (line: PayrollLine) => number,
): Column => ({ header, width: 16, money: true, value });

const COLUMNS: Column[] = [
  { header: 'STT', width: 6, value: (_l, i) => i + 1 },
  { header: 'Mã nhân viên', width: 14, value: (l) => l.employeeCode },
  { header: 'Họ và tên', width: 28, value: (l) => l.fullName },
  money('Lương tháng', (l) => l.terms.baseSalary),
  { header: 'Công', width: 8, value: (l) => l.attendance.work },
  {
    header: 'Tăng ca (giờ)',
    width: 12,
    value: (l) => l.attendance.overtimeTotal,
  },
  money('Lương theo công', (l) => l.result.salary),
  money('Tiền tăng ca', (l) => l.result.overtimePay),
  money('Phụ cấp', (l) => l.result.allowanceTotal),
  ...ITEM_KINDS.slice(0, 5).map((k) =>
    money(ITEM_LABEL[k], (l) => itemOf(l, k)),
  ),
  money('Tổng thu nhập', (l) => l.result.gross),
  money('Mức đóng BHXH', (l) => l.result.insurance.base),
  money('BHXH, BHYT, BHTN', (l) => l.result.insurance.employeeTotal),
  money('Thu nhập tính thuế', (l) => l.result.taxable),
  money('Thuế TNCN', (l) => l.result.tax),
  ...ITEM_KINDS.slice(5).map((k) => money(ITEM_LABEL[k], (l) => itemOf(l, k))),
  money('Thực lĩnh', (l) => l.result.net),
  money('Công ty đóng BH', (l) => l.result.insurance.employerTotal),
  money('Tổng chi phí', (l) => l.result.employerCost),
];

/** Bảng lương một chi nhánh một tháng; dòng cuối cộng bằng công thức để đối chiếu với file Excel cũ. */
export async function buildPayrollWorkbook(
  sheet: PayrollSheet,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Bang_luong', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: HEADER_ROW }],
  });
  ws.getCell(1, 1).value =
    `BẢNG LƯƠNG THÁNG ${viMonth(sheet.period)} - ${sheet.branch.name}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(2, 1).value =
    `Công chuẩn: ${sheet.standardDays}. ${sheet.status === 'LOCKED' ? 'Đã chốt' : 'Bản nháp, chưa chốt'}`;
  const last = HEADER_ROW + sheet.lines.length;
  COLUMNS.forEach((column, c) => {
    const col = c + 1;
    ws.getColumn(col).width = column.width;
    const header = ws.getCell(HEADER_ROW, col);
    header.value = column.header;
    header.font = { bold: true };
    header.alignment = { wrapText: true, vertical: 'middle' };
    sheet.lines.forEach((line, r) => {
      const cell = ws.getCell(HEADER_ROW + 1 + r, col);
      cell.value = column.value(line, r);
      if (column.money) cell.numFmt = MONEY_FMT;
    });
    if (column.money && sheet.lines.length) {
      const letter = ws.getColumn(col).letter;
      const total = ws.getCell(last + 1, col);
      total.value = {
        formula: `SUM(${letter}${HEADER_ROW + 1}:${letter}${last})`,
        result: sheet.lines.reduce(
          (sum, line, i) => sum + Number(column.value(line, i)),
          0,
        ),
      };
      total.numFmt = MONEY_FMT;
      total.font = { bold: true };
    }
  });
  ws.getCell(last + 1, 3).value = 'Tổng cộng';
  ws.getCell(last + 1, 3).font = { bold: true };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
