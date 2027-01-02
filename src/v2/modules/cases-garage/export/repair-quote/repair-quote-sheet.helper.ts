import type * as ExcelJS from 'exceljs';
import type { RepairQuoteModel } from './repair-quote.model';

export const MONEY = '#,##0';
/**
 * Chữ canh trái trong ô có viền: chừa khoảng trống bằng dấu chấm (khoảng 3px) để không sát vạch. Thụt lề của
 * Excel nhỏ nhất cũng khoảng 9px nên không dùng.
 */
const PADDED_TEXT = '_.@';
const FONT = 'Arial';
export const THIN: ExcelJS.Border = {
  style: 'thin',
  color: { argb: 'FF000000' },
};
export const ALL: Partial<ExcelJS.Borders> = {
  top: THIN,
  bottom: THIN,
  left: THIN,
  right: THIN,
};
export interface RepairQuoteCompany {
  companyName?: string | null;
  address?: string | null;
  phone?: string | null;
}

export interface CellStyle {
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

/** Định dạng phần trăm; số nguyên không để lại dấu chấm thừa (`8%`, `7.5%`). */
export const percentFormat = (value: number | null | undefined) =>
  Number.isInteger(value ?? 0) ? '0"%"' : '0.0#"%"';

/** Ước lượng chiều cao dòng (pt) cho chữ xuống dòng trong vùng rộng `widthChars` ký tự. */
export function estimateRowHeight(text: string, widthChars: number): number {
  const lines = Math.max(1, Math.ceil((text.length * 1.1) / widthChars));
  return Math.max(15, lines * 13);
}

/** Lưới ô: đặt giá trị theo dòng/cột (từ 1), gộp ô và chép kiểu cho cả vùng gộp để viền liền. */
export function grid(sheet: ExcelJS.Worksheet, fontName = FONT) {
  const style = (cell: ExcelJS.Cell, s: CellStyle) => {
    cell.font = {
      name: fontName,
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
    else if (s.border?.left && (s.align ?? 'left') === 'left')
      cell.numFmt = PADDED_TEXT;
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

export const runs = (
  label: string,
  value: string,
): ExcelJS.CellRichTextValue => ({
  richText: [
    // Dấu cách đầu chừa lề như `PADDED_TEXT`, vì chữ nhiều kiểu không theo định dạng ô.
    { text: ` ${label}: `, font: { name: FONT, size: 10, bold: true } },
    { text: value, font: { name: FONT, size: 10 } },
  ],
});

export type QuoteGrid = ReturnType<typeof grid>;

const chars = (widths: readonly number[]) =>
  widths.reduce((total, width) => total + width, 0) - 2;

/** Độ rộng cột và khổ giấy A4 dọc, vừa bề ngang một trang. */
export function setupQuotePage(
  sheet: ExcelJS.Worksheet,
  widths: readonly number[],
): void {
  sheet.columns = widths.map((width) => ({ width }));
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
}

/**
 * Phần đầu của mọi mẫu báo giá: khổ giấy, đầu công ty, tiêu đề, hai ô khách và xe. Có `insurerName` (mẫu
 * bảo hiểm) thì ô khách thêm dòng Bảo hiểm. Trả về dòng đầu của bảng hạng mục.
 */
export function putQuoteHeading(
  sheet: ExcelJS.Worksheet,
  g: QuoteGrid,
  layout: { widths: readonly number[]; title?: string },
  party: RepairQuoteModel['party'],
  company?: RepairQuoteCompany,
  insurerName?: string,
): number {
  setupQuotePage(sheet, layout.widths);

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
    layout.title ?? 'BÁO GIÁ SỬA CHỮA',
    { bold: true, size: 16, align: 'center' },
    layout.widths.length,
  );
  g.height(5, 26);
  g.put(6, 1, `Ngày xe vào: ${party.receivedDate}`, {}, 3);
  g.put(6, 4, `Số lệnh: ${party.caseCode}`, { align: 'center' }, 4);
  g.put(
    6,
    8,
    `Thời gian nhận xe: ${party.receivedTime}`,
    { align: 'right' },
    layout.widths.length - 7,
  );

  const left: [string, string][] = [
    ['Tên KH', party.customerName],
    ['Địa chỉ', party.address],
    ['Điện thoại', party.phone],
    ['Mã số thuế', party.taxCode],
    ['Lái xe / Điện thoại', party.driverName],
    ...(insurerName === undefined
      ? []
      : [['Bảo hiểm', insurerName] as [string, string]]),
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
  const leftChars = chars(layout.widths.slice(0, 5));
  const rightChars = chars(layout.widths.slice(5));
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
      layout.widths.length - 5,
    );
    g.height(r, estimateRowHeight(`${lLabel}: ${lValue}`, leftChars));
    g.height(r, estimateRowHeight(`${rLabel}: ${rValue}`, rightChars));
  }
  return boxTop + boxRows + 1;
}
