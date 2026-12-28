import type {
  QuotePartyAmounts,
  RepairQuoteInsurance,
} from './repair-quote-insurance.model';
import {
  hasOverPayment,
  type QuotePayment,
} from './repair-quote-payment.model';
import {
  ALL,
  MONEY,
  type CellStyle,
  type QuoteGrid,
} from './repair-quote-sheet.helper';

/** Cột đầu và số cột gộp. */
export type SplitColumn = [col: number, span: number];

export interface SplitColumns {
  internal: SplitColumn;
  customer: SplitColumn;
  insurer: SplitColumn;
  total: SplitColumn;
}

const style: CellStyle = {
  border: ALL,
  wrap: true,
  align: 'center',
  bold: true,
  italic: true,
};
const NO_PAYMENT: QuotePayment = { paid: 0, remaining: 0, over: 0 };
/** Không biết chắc bên nào đã trả thì in gạch, không in số đoán. */
const UNKNOWN = '—';

/**
 * Bảng chia Nội bộ / Khách hàng / BH / Tổng thành, dùng chung Báo giá xe bảo hiểm và Quyết toán lệnh: tiền phải
 * trả rồi Đã TT, Còn phải TT, Thu dư (khi có). Trả về dòng cuối của bảng.
 */
export function putPayerSplit(
  g: QuoteGrid,
  top: number,
  { split, payments }: Pick<RepairQuoteInsurance, 'split' | 'payments'>,
  at: SplitColumns,
): number {
  const columns: [
    string,
    QuotePartyAmounts,
    QuotePayment | null,
    SplitColumn,
  ][] = [
    ['Nội bộ thanh toán', split.internal, NO_PAYMENT, at.internal],
    ['Khách hàng thanh toán', split.customer, payments.customer, at.customer],
    ['BH thanh toán', split.insurer, payments.insurer, at.insurer],
    ['Tổng thành', split.total, payments.total, at.total],
  ];
  const dueRows: [string, keyof QuotePartyAmounts][] = [
    ['Thành tiền', 'preTax'],
    ['Thuế', 'tax'],
    ['Tổng cộng', 'afterTax'],
  ];
  const paymentRows: [string, keyof QuotePayment][] = [
    ['Đã TT', 'paid'],
    ['Còn phải TT', 'remaining'],
  ];
  if (hasOverPayment(payments.total)) paymentRows.push(['Thu dư', 'over']);

  g.put(top, 1, null, style, 2);
  for (const [label, , , [col, span]] of columns)
    g.put(top, col, label, style, span);
  let r = top;
  const putRow = (
    label: string,
    valueOf: (column: (typeof columns)[number]) => number | string,
  ) => {
    r += 1;
    g.put(r, 1, label, { ...style, align: 'right' }, 2);
    for (const column of columns) {
      const [col, span] = column[3];
      g.put(r, col, valueOf(column), { ...style, numFmt: MONEY }, span);
    }
  };
  for (const [label, key] of dueRows) putRow(label, ([, due]) => due[key]);
  for (const [label, key] of paymentRows)
    putRow(label, ([, , payment]) => payment?.[key] ?? UNKNOWN);
  return r;
}
