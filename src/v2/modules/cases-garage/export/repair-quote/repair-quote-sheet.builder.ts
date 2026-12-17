import type * as ExcelJS from 'exceljs';
import type { RepairQuoteGroup, RepairQuoteModel } from './repair-quote.model';
import { viMoneyWords } from './vi-money-words';

/** STT, Mã số, Nội dung, ĐVT, SL, Đơn giá, Thành tiền, %CK, Tiền sau CK, %VAT. */
export const REPAIR_QUOTE_COLUMN_WIDTHS = [5, 12, 38, 7, 6, 11, 12, 6, 12, 6];
const COLS = REPAIR_QUOTE_COLUMN_WIDTHS.length;
const MONEY = '#,##0';
const FONT = 'Arial';
const THIN: ExcelJS.Border = { style: 'thin', color: { argb: 'FF000000' } };
const ALL: Partial<ExcelJS.Borders> = {
  top: THIN,
  bottom: THIN,
  left: THIN,
  right: THIN,
};
const NOTE =
  'Báo giá có giá trị trong 7 ngày từ thời điểm báo giá. Bảo hành 1 năm hoặc 20.000 km theo tiêu chuẩn của điều kiện bảo hành.';

export interface RepairQuoteCompany {
  companyName?: string | null;
  address?: string | null;
  phone?: string | null;
}

interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  size?: number;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
  valign?: 'top' | 'middle';
  numFmt?: string;
  border?: Partial<ExcelJS.Borders>;
  fill?: string;
}

/** Ước lượng chiều cao dòng (pt) cho chữ xuống dòng trong vùng rộng `widthChars` ký tự. */
export function estimateRowHeight(text: string, widthChars: number): number {
  const lines = Math.max(1, Math.ceil((text.length * 1.1) / widthChars));
  return Math.max(15, lines * 13);
}

/** Lưới ô: đặt giá trị theo dòng/cột (từ 1), gộp ô và chép kiểu cho cả vùng gộp để viền liền. */
function grid(sheet: ExcelJS.Worksheet) {
  const style = (cell: ExcelJS.Cell, s: CellStyle) => {
    cell.font = {
      name: FONT,
      size: s.size ?? 10,
      bold: s.bold,
      italic: s.italic,
    };
    cell.alignment = {
      horizontal: s.align,
      vertical: s.valign ?? 'middle',
      wrapText: s.wrap,
    };
    if (s.numFmt) cell.numFmt = s.numFmt;
    if (s.border) cell.border = s.border;
    if (s.fill) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: s.fill },
      };
    }
  };
  const put = (
    r: number,
    c: number,
    value: ExcelJS.CellValue,
    s: CellStyle = {},
    span = 1,
    rowSpan = 1,
  ) => {
    for (let dr = 0; dr < rowSpan; dr += 1) {
      for (let dc = 0; dc < span; dc += 1)
        style(sheet.getCell(r + dr, c + dc), s);
    }
    sheet.getCell(r, c).value = value;
    if (span > 1 || rowSpan > 1)
      sheet.mergeCells(r, c, r + rowSpan - 1, c + span - 1);
  };
  const height = (r: number, value: number) => {
    const row = sheet.getRow(r);
    row.height = Math.max(row.height ?? 0, value);
  };
  return { put, height };
}

const runs = (label: string, value: string): ExcelJS.CellRichTextValue => ({
  richText: [
    { text: `${label}: `, font: { name: FONT, size: 10, bold: true } },
    { text: value, font: { name: FONT, size: 10 } },
  ],
});

/** Dựng sheet "Báo giá sửa chữa" cùng bố cục bản in A4 (logo do workbook builder chèn). */
export function buildRepairQuoteSheet(
  sheet: ExcelJS.Worksheet,
  model: RepairQuoteModel,
  company?: RepairQuoteCompany,
): void {
  const { party, totals } = model;
  const g = grid(sheet);
  sheet.columns = REPAIR_QUOTE_COLUMN_WIDTHS.map((width) => ({ width }));
  sheet.views = [{ showGridLines: false }];
  sheet.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.35,
      right: 0.35,
      top: 0.4,
      bottom: 0.4,
      header: 0.2,
      footer: 0.2,
    },
  };

  // Đầu công ty ở cột A–G; logo do service chèn vào góc phải (H–J).
  const name = company?.companyName?.trim();
  if (name) g.put(1, 1, name, { bold: true, size: 12 }, 7);
  if (company?.address?.trim()) {
    g.put(2, 1, `Địa chỉ: ${company.address.trim()}`, { wrap: true }, 7);
  }
  if (company?.phone?.trim())
    g.put(3, 1, `Hotline: ${company.phone.trim()}`, {}, 7);
  g.height(4, 12);

  g.put(
    5,
    1,
    'BÁO GIÁ SỬA CHỮA',
    { bold: true, size: 16, align: 'center' },
    COLS,
  );
  g.height(5, 26);
  g.put(6, 1, `Ngày xe vào: ${party.receivedDate}`, {}, 3);
  g.put(6, 4, `Số lệnh: ${party.caseCode}`, { align: 'center' }, 4);
  g.put(
    6,
    8,
    `Thời gian nhận xe: ${party.receivedTime}`,
    { align: 'right' },
    3,
  );

  const left: [string, string][] = [
    ['Tên KH', party.customerName],
    ['Địa chỉ', party.address],
    ['Điện thoại', party.phone],
    ['Mã số thuế', party.taxCode],
    ['Lái xe / Điện thoại', party.driverName],
  ];
  const right: [string, string][] = [
    ['Biển số', party.licensePlate],
    ['Hiệu xe', party.brand],
    ['Dòng xe', party.model],
    ['Số khung', party.chassisNumber],
    ['Số máy', party.engineNumber],
    ['Số km', party.odometer],
    ['Thời gian giao xe dự kiến', party.expectedDelivery],
  ];
  const boxTop = 8;
  const boxRows = Math.max(left.length, right.length);
  for (let i = 0; i < boxRows; i += 1) {
    const border: Partial<ExcelJS.Borders> = {
      left: THIN,
      right: THIN,
      ...(i === 0 ? { top: THIN } : {}),
      ...(i === boxRows - 1 ? { bottom: THIN } : {}),
    };
    const [lLabel, lValue] = left[i] ?? ['', ''];
    const [rLabel, rValue] = right[i] ?? ['', ''];
    const r = boxTop + i;
    g.put(
      r,
      1,
      lLabel ? runs(lLabel, lValue) : null,
      { wrap: true, border },
      5,
    );
    g.put(
      r,
      6,
      rLabel ? runs(rLabel, rValue) : null,
      { wrap: true, border },
      5,
    );
    g.height(r, estimateRowHeight(`${lLabel}: ${lValue}`, 66));
    g.height(r, estimateRowHeight(`${rLabel}: ${rValue}`, 47));
  }

  // Bảng hạng mục.
  const head: CellStyle = {
    bold: true,
    align: 'center',
    wrap: true,
    border: ALL,
    fill: 'FFD9D9D9',
  };
  let r = boxTop + boxRows + 1;
  [
    'STT',
    'Mã số',
    'Nội dung sửa chữa',
    'ĐVT',
    'SL',
    'Đơn giá',
    'Thành tiền',
    '%CK',
    'Tiền sau CK',
    '%VAT',
  ].forEach((label, i) => g.put(r, i + 1, label, head));
  g.height(r, 20);

  const cell: CellStyle = { border: ALL, wrap: true };
  const center: CellStyle = { ...cell, align: 'center' };
  const money: CellStyle = { ...cell, align: 'right', numFmt: MONEY };
  const plain: CellStyle = { ...cell, align: 'right' };
  const group = (title: string, data: RepairQuoteGroup) => {
    r += 1;
    g.put(r, 1, title, { ...cell, bold: true, fill: 'FFF2F2F2' }, COLS);
    for (const row of data.rows) {
      r += 1;
      g.put(r, 1, row.stt, center);
      g.put(r, 2, row.code, cell);
      g.put(r, 3, row.name, cell);
      g.put(r, 4, row.unit, center);
      g.put(r, 5, row.quantity, plain);
      g.put(r, 6, row.unitPrice, money);
      g.put(r, 7, row.amount, money);
      g.put(r, 8, row.discountRate, plain);
      g.put(r, 9, row.afterDiscount, money);
      g.put(r, 10, row.taxRate, plain);
      g.height(r, estimateRowHeight(row.name, 38));
    }
    r += 1;
    g.put(r, 1, `Tổng Cộng ${title}`, { ...cell, bold: true }, 6);
    g.put(r, 7, data.amount, { ...money, bold: true });
    g.put(r, 8, null, cell);
    g.put(r, 9, data.afterDiscount, { ...money, bold: true });
    g.put(r, 10, null, cell);
  };
  group('NHÂN CÔNG - DỊCH VỤ', model.services);
  group('VẬT TƯ PHỤ TÙNG', model.parts);

  // Ghi chú bảo hành và tổng tiền.
  const top = r + 2;
  g.put(
    top,
    1,
    NOTE,
    { border: ALL, italic: true, wrap: true, valign: 'top' },
    5,
    3,
  );
  // Ghi chú sửa chữa khi hoàn thành: khung ngay dưới ghi chú bảo hành, cạnh các dòng tổng tiền.
  if (party.completionNote) {
    g.put(
      top + 3,
      1,
      `Ghi chú: ${party.completionNote}`,
      { border: ALL, wrap: true, valign: 'top' },
      5,
      3,
    );
  }
  const sums: [string, number, boolean?][] = [
    ['Cộng', totals.subtotal],
    ['Tổng CK', totals.discount],
    ['Thuế VAT', totals.vat],
    ['Tổng cộng', totals.total, true],
    ['Đã TT', totals.paid],
    ['Còn phải TT', totals.remaining, true],
  ];
  sums.forEach(([label, value, bold], i) => {
    g.put(top + i, 7, label, { bold }, 2);
    g.put(top + i, 9, value, { bold, align: 'right', numFmt: MONEY }, 2);
  });

  const words = top + sums.length + 1;
  g.put(
    words,
    1,
    `Số tiền bằng chữ: ${viMoneyWords(totals.total)}`,
    { italic: true, wrap: true },
    COLS,
  );

  // Ba ô chữ ký.
  const sign = words + 2;
  const signers: [string, number, number][] = [
    ['CỐ VẤN DỊCH VỤ', 1, 3],
    ['GIÁM ĐỐC DỊCH VỤ', 4, 4],
    ['KHÁCH HÀNG', 8, 3],
  ];
  for (const [label, col, span] of signers) {
    g.put(sign, col, label, { bold: true, align: 'center' }, span);
    g.put(
      sign + 1,
      col,
      '(Ký, họ tên)',
      { italic: true, align: 'center' },
      span,
    );
  }
  if (party.advisorName) {
    g.put(sign + 6, 1, party.advisorName, { bold: true, align: 'center' }, 3);
  }
}
