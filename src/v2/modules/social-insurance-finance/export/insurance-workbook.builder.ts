import * as ExcelJS from 'exceljs';
import type { InsuranceSheet } from '../services/social-insurance.service';
import type {
  ChangeKind,
  CompareRow,
  CompareStatus,
} from '../social-insurance.types';

const STATUS: Record<CompareStatus, string> = {
  MATCH: 'Khớp',
  MISSING: 'C12 thiếu người này',
  EXTRA: 'C12 thừa người này',
  BASE_DIFF: 'Lệch mức đóng',
  AMOUNT_DIFF: 'Lệch số tiền',
};
const CHANGE: Record<ChangeKind, string> = {
  INCREASE: 'Tăng',
  DECREASE: 'Giảm',
  BASE_CHANGE: 'Đổi mức đóng',
};

type Cell = string | number | null;
type Column<T> = [header: string, width: number, value: (row: T) => Cell];

const ROWS: Column<CompareRow>[] = [
  ['Mã nhân viên', 14, (r) => r.employeeCode],
  ['Họ và tên', 28, (r) => r.fullName],
  ['Mã số BHXH', 16, (r) => r.code],
  ['Mức đóng', 16, (r) => r.base],
  ['Người lao động đóng', 18, (r) => r.employee],
  ['Công ty đóng', 16, (r) => r.employer],
  ['Tổng phải đóng', 16, (r) => r.total],
  ['Mức đóng C12', 16, (r) => r.c12Base],
  ['Số tiền C12', 16, (r) => r.c12Amount],
  ['Chênh lệch', 16, (r) => r.difference],
  ['Kết quả', 22, (r) => r.status && STATUS[r.status]],
  ['Ghi chú', 36, (r) => r.note],
];

function fill<T>(ws: ExcelJS.Worksheet, columns: Column<T>[], rows: T[]) {
  ws.columns = columns.map(([header, width]) => ({ header, width }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const row of rows) {
    const added = ws.addRow(columns.map(([, , value]) => value(row)));
    added.eachCell((cell) => {
      if (typeof cell.value === 'number') cell.numFmt = '#,##0;[Red]-#,##0';
    });
  }
}

/** Bảng đóng BHXH kèm kết quả so C12, và danh sách tăng giảm ở sheet thứ hai. */
export async function buildInsuranceWorkbook(
  sheet: InsuranceSheet,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  fill(workbook.addWorksheet('Bang_dong'), ROWS, sheet.rows);
  fill(
    workbook.addWorksheet('Tang_giam'),
    [
      ['Loại', 16, (r) => CHANGE[r.kind]],
      ['Mã nhân viên', 14, (r) => r.employeeCode],
      ['Họ và tên', 28, (r) => r.fullName],
      ['Mã số BHXH', 16, (r) => r.code],
      ['Mức đóng tháng trước', 20, (r) => r.before],
      ['Mức đóng tháng này', 20, (r) => r.after],
    ],
    sheet.changes ?? [],
  );
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
