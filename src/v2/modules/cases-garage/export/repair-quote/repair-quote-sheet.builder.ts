import type * as ExcelJS from 'exceljs';
import type { RepairQuoteGroup, RepairQuoteModel } from './repair-quote.model';
import { hasOverPayment } from './repair-quote-payment.model';
import {
  ALL,
  estimateRowHeight,
  grid,
  MONEY,
  putQuoteHeading,
  type CellStyle,
  type RepairQuoteCompany,
} from './repair-quote-sheet.helper';
import { viMoneyWords } from './vi-money-words';

/** STT, Mã số, Nội dung, ĐVT, SL, Đơn giá, Thành tiền, %CK, Tiền sau CK, %VAT. */
export const REPAIR_QUOTE_COLUMN_WIDTHS = [5, 12, 38, 7, 6, 11, 12, 6, 12, 6];
const COLS = REPAIR_QUOTE_COLUMN_WIDTHS.length;
const NOTE =
  'Báo giá có giá trị trong 7 ngày từ thời điểm báo giá. Bảo hành 1 năm hoặc 20.000 km theo tiêu chuẩn của điều kiện bảo hành.';

/** Dựng sheet "Báo giá sửa chữa" cùng bố cục bản in A4 (logo do workbook builder chèn); `title` để đổi tiêu đề. */
export function buildRepairQuoteSheet(
  sheet: ExcelJS.Worksheet,
  model: RepairQuoteModel,
  company?: RepairQuoteCompany,
  title?: string,
): void {
  const { party, totals } = model;
  const g = grid(sheet);
  let r = putQuoteHeading(
    sheet,
    g,
    { widths: REPAIR_QUOTE_COLUMN_WIDTHS, title },
    party,
    company,
  );

  // Bảng hạng mục.
  const head: CellStyle = {
    bold: true,
    align: 'center',
    wrap: true,
    border: ALL,
    fill: 'FFD9D9D9',
  };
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
    ...(totals.internalPaid > 0
      ? ([['Nội bộ thanh toán', totals.internalPaid]] as [string, number][])
      : []),
    ['Thuế VAT', totals.vat],
    ['Tổng cộng', totals.total, true],
    ['Đã TT', totals.paid],
    ['Còn phải TT', totals.remaining, true],
  ];
  if (hasOverPayment(totals)) sums.push(['Thu dư', totals.over, true]);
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
