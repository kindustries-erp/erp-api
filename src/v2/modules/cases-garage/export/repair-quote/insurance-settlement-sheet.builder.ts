import type * as ExcelJS from 'exceljs';
import { INSURANCE_SETTLEMENT_COMPANY } from './insurance-settlement-company.config';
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
  setupQuotePage,
  THIN,
  type CellStyle,
  type QuoteGrid,
} from './repair-quote-sheet.helper';

/**
 * Độ rộng cột (pt) đo theo bản in A4. Cột "Tên công việc" tách thành ba (42 + 87 + 34) để vạch của bảng chia theo
 * bên trả nằm đúng chỗ như bản in mà không phải gộp ô ở các cột tiền.
 */
const WIDTHS_PT = [27, 42, 87, 34, 32, 22, 32, 55, 58, 30, 60, 58];
export const INSURANCE_SETTLEMENT_COLUMN_WIDTHS = WIDTHS_PT.map(
  (pt) => Math.round(((pt / 0.75 - 5) / 7) * 100) / 100,
);
/** Cột đầu và số cột gộp của từng cột trên bản in. */
const COL = {
  stt: 1,
  name: 2,
  unit: 5,
  quantity: 6,
  tax: 7,
  price: 8,
  amount: 9,
  discount: 10,
  total: 11,
  invoice: 12,
};
const NAME_SPAN = 3;
const LABEL_SPAN = 7;
const COLS = WIDTHS_PT.length;
const FONT = 'Times New Roman';

const cell: CellStyle = { border: ALL, wrap: true };
const center: CellStyle = { ...cell, align: 'center' };
const money: CellStyle = { ...cell, align: 'right', numFmt: MONEY };

/** Sheet "Quyết toán lệnh" của xe bảo hiểm, cùng bố cục bản in A4 phía web. */
export function buildInsuranceSettlementSheet(
  sheet: ExcelJS.Worksheet,
  party: RepairQuoteModel['party'],
  insurance: RepairQuoteInsurance,
): void {
  const g = grid(sheet, FONT);
  setupQuotePage(sheet, INSURANCE_SETTLEMENT_COLUMN_WIDTHS);
  let r = putHeading(g, party, insurance.insurerName);
  r = putLines(g, r + 1, insurance);
  r = putSplit(g, r + 2, insurance.split);
  putSigners(g, r + 2, party.advisorName);
}

/** Đầu công ty, tiêu đề và hai ô khách, xe; trả về dòng trống trước bảng hạng mục. */
function putHeading(
  g: QuoteGrid,
  party: RepairQuoteModel['party'],
  insurerName: string,
): number {
  const { companyName, addressLines, phone } = INSURANCE_SETTLEMENT_COMPANY;
  [companyName, ...addressLines, `Hotline: ${phone}`].forEach((text, i) => {
    g.put(i + 1, 1, text, { bold: i === 0 }, LABEL_SPAN);
    g.height(i + 1, 19.6);
  });
  const title = 6;
  g.put(
    title,
    1,
    'QUYẾT TOÁN LỆNH',
    { bold: true, size: 20, align: 'center' },
    COLS,
  );
  g.height(title, 27);
  const info: CellStyle = { italic: true, align: 'center' };
  g.put(title + 1, 1, `Ngày xe vào: ${party.receivedDate}`, info, 4);
  g.put(title + 1, 5, `Số lệnh: ${party.caseCode}`, info, 4);
  g.put(title + 1, 9, `Thời gian nhận xe: ${party.receivedTime}`, info, 4);

  // Mỗi ô có hai phần: phần sau (Điện thoại lái xe, Số km) chỉ dùng ở một dòng.
  const left: [string, string?][] = [
    [`Tên KH: ${party.customerName}`],
    [`Địa chỉ: ${party.address}`],
    [`Điện thoại: ${party.phone.replace(/^\+84 /, '0')}`],
    [`Mã số thuế: ${party.taxCode}`],
    [`Lái xe: ${party.driverName}`, 'Điện thoại:'],
    [`Bảo hiểm: ${insurerName}`],
  ];
  const right: [string, string?][] = [
    [`Biển số: ${party.licensePlate}`],
    [`Hiệu xe: ${party.brand}`],
    [`Dòng xe: ${party.model}`],
    [`Số khung: ${party.chassisNumber}`],
    [`Số máy: ${party.engineNumber}`, `Số km: ${party.odometer}`],
    [`Thời gian giao xe dự kiến ${party.expectedDelivery}`],
  ];
  const top = title + 2;
  left.forEach((texts, i) => {
    const edge: Partial<ExcelJS.Borders> = {
      ...(i === 0 ? { top: THIN } : {}),
      ...(i === left.length - 1 ? { bottom: THIN } : {}),
    };
    putBoxRow(g, top + i, [1, 4, 3], texts, edge);
    putBoxRow(g, top + i, [8, 3, 2], right[i], edge);
    g.height(top + i, estimateRowHeight(texts[0], 56));
  });
  return top + left.length;
}

/** Một dòng trong ô bo: `[cột đầu, số cột phần trước, số cột phần sau]`. */
function putBoxRow(
  g: QuoteGrid,
  r: number,
  [col, first, second]: [number, number, number],
  [text, extra]: [string, string?],
  edge: Partial<ExcelJS.Borders>,
): void {
  if (extra === undefined) {
    const border = { ...edge, left: THIN, right: THIN };
    g.put(r, col, text, { wrap: true, border }, first + second);
    return;
  }
  g.put(r, col, text, { wrap: true, border: { ...edge, left: THIN } }, first);
  g.put(r, col + first, extra, { border: { ...edge, right: THIN } }, second);
}

/** Bảng hạng mục, ba dòng tổng và bốn dòng điều chỉnh; trả về dòng cuối. */
function putLines(
  g: QuoteGrid,
  top: number,
  { rows, totals, adjustments, split }: RepairQuoteInsurance,
): number {
  let r = top;
  const head: CellStyle = { ...center, bold: true };
  g.put(r, COL.stt, 'STT', head);
  g.put(r, COL.name, 'Tên công việc', head, NAME_SPAN);
  const heads: [number, string][] = [
    [COL.unit, 'ĐVT'],
    [COL.quantity, 'SL'],
    [COL.tax, '% VAT'],
    [COL.price, 'Đơn giá'],
    [COL.amount, 'Thành tiền'],
    [COL.discount, 'Giảm'],
    [COL.total, 'Tổng thành'],
    [COL.invoice, 'Đơn giá XHĐ'],
  ];
  heads.forEach(([col, label]) => g.put(r, col, label, head));
  g.height(r, 28);
  for (const row of rows) {
    r += 1;
    const discount = row.discountRate ?? 0;
    g.put(r, COL.stt, row.stt, center);
    g.put(r, COL.name, row.name, cell, NAME_SPAN);
    g.put(r, COL.unit, row.unit, center);
    g.put(r, COL.quantity, row.quantity, center);
    g.put(r, COL.tax, row.taxRate, {
      ...center,
      numFmt: percentFormat(row.taxRate),
    });
    g.put(r, COL.price, row.unitPrice, money);
    g.put(r, COL.amount, row.amount, money);
    g.put(r, COL.discount, discount, {
      ...center,
      numFmt: percentFormat(discount),
    });
    g.put(r, COL.total, row.afterDiscount, money);
    g.put(r, COL.invoice, row.invoiceAmount || null, money);
    g.height(r, estimateRowHeight(row.name, 34));
  }

  const strong: CellStyle = { ...money, bold: true };
  const sums: [string, number, number | null][] = [
    ['Thành tiền', totals.amount, null],
    ['Tiền thuế (VAT)', totals.tax, null],
    ['Tổng cộng', totals.total, split.total.preTax],
  ];
  for (const [label, value, invoice] of sums) {
    r += 1;
    g.put(r, 1, label, { ...cell, bold: true }, LABEL_SPAN);
    g.put(r, COL.price, null, cell, 3);
    g.put(r, COL.total, value, strong);
    g.put(r, COL.invoice, invoice, strong);
  }
  // Cột Đơn giá XHĐ để trống, không viền như bản in.
  const adjustRows: [string, number, string][] = [
    ['Giảm giá', adjustments.discountRate, '0.00"%"'],
    ['Miễn thường', adjustments.deductible, MONEY],
    ['Giảm trừ', adjustments.penalty, MONEY],
    ['Nội bộ khuyến mại', adjustments.internalPromotion, MONEY],
  ];
  for (const [label, value, numFmt] of adjustRows) {
    r += 1;
    g.put(r, 1, label, head, LABEL_SPAN);
    g.put(r, COL.price, value, { ...head, numFmt }, 4);
  }
  return r;
}

/** Bảng chia theo bên trả, thẳng mép phải cột Tổng thành; trả về dòng cuối. */
function putSplit(
  g: QuoteGrid,
  top: number,
  split: RepairQuoteInsurance['split'],
): number {
  const style: CellStyle = { ...center, bold: true, italic: true };
  const columns: [string, QuotePartyAmounts, number, number][] = [
    ['Nội bộ thanh toán', split.internal, 3, 1],
    ['Khách hàng thanh toán', split.customer, 4, 4],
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

function putSigners(g: QuoteGrid, top: number, advisorName: string): void {
  const signers: [string, string, number, number][] = [
    ['KHÁCH HÀNG', '', 1, 7],
    ['CỐ VẤN DỊCH VỤ', advisorName, 8, 4],
  ];
  for (const [label, name, col, span] of signers) {
    g.put(top, col, label, { bold: true, align: 'center' }, span);
    g.put(
      top + 1,
      col,
      '(Ký và ghi rõ họ tên)',
      { italic: true, align: 'center' },
      span,
    );
    if (name) g.put(top + 5, col, name, { bold: true, align: 'center' }, span);
  }
}
