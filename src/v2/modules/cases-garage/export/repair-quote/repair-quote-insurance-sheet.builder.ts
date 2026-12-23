import type * as ExcelJS from 'exceljs';
import type {
  QuotePartyAmounts,
  RepairQuoteInsurance,
} from './repair-quote-insurance.model';
import type { RepairQuoteModel } from './repair-quote.model';
import {
  ALL,
  estimateRowHeight,
  grid,
  MONEY,
  percentFormat,
  putQuoteHeading,
  type CellStyle,
  type RepairQuoteCompany,
} from './repair-quote-sheet.helper';

/** STT, Tên công việc, ĐVT, SL, %VAT, Đơn giá, Thành tiền, KHTT, BHTT, Giảm giá, Tổng thành. */
export const INSURANCE_QUOTE_COLUMN_WIDTHS = [
  5, 32, 7, 6, 7, 11, 12, 11, 11, 7, 13,
];
const COLS = INSURANCE_QUOTE_COLUMN_WIDTHS.length;
const HEADS = [
  'STT',
  'Tên công việc',
  'ĐVT',
  'SL',
  '% VAT',
  'Đơn giá',
  'Thành tiền',
  'KHTT',
  'BHTT',
  'Giảm giá',
  'Tổng thành (VNĐ)',
];

const cell: CellStyle = { border: ALL, wrap: true };
const center: CellStyle = { ...cell, align: 'center' };
const money: CellStyle = { ...cell, align: 'right', numFmt: MONEY };
const percent = (value: number | null): CellStyle => ({
  ...center,
  numFmt: percentFormat(value),
});

/** Sheet "Báo giá sửa chữa" của xe bảo hiểm: mỗi dòng tách KHTT/BHTT, cuối là bảng chia theo bên trả. */
export function buildInsuranceQuoteSheet(
  sheet: ExcelJS.Worksheet,
  party: RepairQuoteModel['party'],
  insurance: RepairQuoteInsurance,
  company?: RepairQuoteCompany,
): void {
  const g = grid(sheet);
  let r = putQuoteHeading(
    sheet,
    g,
    { widths: INSURANCE_QUOTE_COLUMN_WIDTHS },
    party,
    company,
    insurance.insurerName,
  );

  const head: CellStyle = { ...center, bold: true, fill: 'FFD9D9D9' };
  HEADS.forEach((label, i) => g.put(r, i + 1, label, head));
  g.height(r, 28);
  for (const row of insurance.rows) {
    r += 1;
    g.put(r, 1, row.stt, center);
    g.put(r, 2, row.name, cell);
    g.put(r, 3, row.unit, center);
    g.put(r, 4, row.quantity, center);
    g.put(r, 5, row.taxRate, percent(row.taxRate));
    g.put(r, 6, row.unitPrice, money);
    g.put(r, 7, row.amount, money);
    g.put(r, 8, row.customerAmount, money);
    g.put(r, 9, row.insurerAmount, money);
    g.put(r, 10, row.discountRate ?? 0, percent(row.discountRate));
    g.put(r, 11, row.afterDiscount, money);
    g.height(r, estimateRowHeight(row.name, 32));
  }

  const { totals, adjustments, split } = insurance;
  const sums: [string, number][] = [
    ['Thành tiền', totals.amount],
    ['Tiền thuế (VAT)', totals.tax],
    ['Tổng cộng', totals.total],
  ];
  for (const [label, value] of sums) {
    r += 1;
    g.put(r, 1, label, { ...cell, bold: true }, 5);
    g.put(r, 6, value, { ...money, bold: true }, COLS - 5);
  }
  const adjustRows: [string, number, string][] = [
    ['Giảm giá', adjustments.discountRate, '0.00"%"'],
    ['Miễn thường', adjustments.deductible, MONEY],
    ['Giảm trừ', adjustments.penalty, MONEY],
    ['Nội bộ khuyến mại', adjustments.internalPromotion, MONEY],
  ];
  for (const [label, value, numFmt] of adjustRows) {
    r += 1;
    g.put(r, 1, label, { ...center, bold: true }, 5);
    g.put(r, 6, value, { ...center, bold: true, numFmt }, COLS - 5);
  }

  r = putSplit(g, r + 2, split);
  putSigners(g, r + 2, party.advisorName);
  if (party.completionNote) {
    g.put(
      r + 10,
      1,
      `Ghi chú: ${party.completionNote}`,
      { border: ALL, wrap: true, valign: 'top' },
      COLS,
    );
    g.height(
      r + 10,
      estimateRowHeight(`Ghi chú: ${party.completionNote}`, 110),
    );
  }
}

/** Bảng chia Nội bộ / Khách hàng / BH / Tổng thành; trả về dòng cuối của bảng. */
function putSplit(
  g: ReturnType<typeof grid>,
  top: number,
  split: RepairQuoteInsurance['split'],
): number {
  const style: CellStyle = { ...center, bold: true, italic: true };
  const columns: [string, QuotePartyAmounts, number, number][] = [
    ['Nội bộ thanh toán', split.internal, 3, 3],
    ['Khách hàng thanh toán', split.customer, 6, 2],
    ['BH thanh toán', split.insurer, 8, 2],
    ['Tổng thành', split.total, 10, 2],
  ];
  const rows: [string, keyof QuotePartyAmounts][] = [
    ['Thành tiền', 'preTax'],
    ['Thuế', 'tax'],
    ['Tổng cộng', 'afterTax'],
  ];
  g.put(top, 1, null, style, 2);
  for (const [label, , col, span] of columns)
    g.put(top, col, label, style, span);
  rows.forEach(([label, key], i) => {
    const r = top + i + 1;
    g.put(r, 1, label, { ...style, align: 'right' }, 2);
    for (const [, amounts, col, span] of columns)
      g.put(r, col, amounts[key], { ...style, numFmt: MONEY }, span);
  });
  return top + rows.length;
}

function putSigners(
  g: ReturnType<typeof grid>,
  top: number,
  advisorName: string,
): void {
  const signers: [string, number, number][] = [
    ['KHÁCH HÀNG', 1, 5],
    ['CỐ VẤN DỊCH VỤ', 6, COLS - 5],
  ];
  for (const [label, col, span] of signers) {
    g.put(top, col, label, { bold: true, align: 'center' }, span);
    g.put(
      top + 1,
      col,
      '(Ký và ghi rõ họ tên)',
      { italic: true, align: 'center' },
      span,
    );
  }
  if (advisorName)
    g.put(top + 6, 6, advisorName, { bold: true, align: 'center' }, COLS - 5);
}
