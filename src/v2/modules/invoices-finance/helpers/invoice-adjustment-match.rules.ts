import {
  isCountedTaxStatus,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import {
  type Balance,
  type DocumentRef,
  type FlowIssue,
  issue,
  toBalance,
} from '@/v2/core/flows/base';

import { matchInvoiceCode } from './invoice-adjustment-match.mapper';
import type { MatchInvoiceRow } from './invoice-adjustment-match.sql';

export interface MatchPair {
  adjustingInvoiceId: string;
  originalInvoiceId: string;
}

const EPSILON = 0.005;
const vnd = (value: number): string =>
  `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value)}đ`;

export const invoiceRef = (row: MatchInvoiceRow): DocumentRef => ({
  type: 'INVOICE',
  id: row.id,
  code: matchInvoiceCode(row),
});

/**
 * Lý do không ghép được một cặp, null khi hợp lệ. Không cho ghép nối tiếp: hóa đơn gốc không được là hóa đơn
 * điều chỉnh đã ghép, và hóa đơn điều chỉnh không được đang có điều chỉnh của chính nó.
 */
function rejectPair(a: MatchInvoiceRow, o: MatchInvoiceRow): string | null {
  const [from, to] = [matchInvoiceCode(a), matchInvoiceCode(o)];
  if (a.id === o.id) return `${from}: không ghép hóa đơn với chính nó`;
  if (a.linked) return `${from}: đã được ghép, hãy bỏ ghép trước`;
  if (a.adjustment_count > 0)
    return `${from}: đang có hóa đơn điều chỉnh ghép vào, không ghép tiếp được`;
  if (!isCountedTaxStatus(a.tax_invoice_status))
    return `${from}: đã bị thay thế hoặc hủy`;
  if (
    a.tax_invoice_status !== TAX_INVOICE_STATUS.ADJUSTMENT &&
    a.total_amount >= 0
  )
    return `${from}: không phải hóa đơn điều chỉnh`;
  if (!a.total_amount) return `${from}: không làm thay đổi số tiền`;
  if (!isCountedTaxStatus(o.tax_invoice_status))
    return `${to}: đã bị thay thế hoặc hủy, hãy chọn hóa đơn còn hiệu lực`;
  if (o.linked) return `${to}: là hóa đơn điều chỉnh đã ghép vào hóa đơn khác`;
  if (o.total_amount <= 0) return `${to}: không phải hóa đơn gốc`;
  if (a.direction !== o.direction)
    return `${from} và ${to} khác chiều mua vào, bán ra`;
  if ((a.seller_tax_code ?? '') !== (o.seller_tax_code ?? ''))
    return `${from} và ${to} khác người bán`;
  if (o.invoice_date > a.invoice_date)
    return `${to}: lập sau hóa đơn điều chỉnh ${from}`;
  return null;
}

/** Kiểm cả lô: từng cặp, hóa đơn lặp lại, và tổng giảm không vượt giá trị còn lại của hóa đơn gốc. */
export function checkMatches(
  pairs: MatchPair[],
  invoices: ReadonlyMap<string, MatchInvoiceRow>,
): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const adjusting = new Set(pairs.map((pair) => pair.adjustingInvoiceId));
  const seen = new Set<string>();
  const change = new Map<string, number>();

  pairs.forEach((pair, index) => {
    const a = invoices.get(pair.adjustingInvoiceId)!;
    const o = invoices.get(pair.originalInvoiceId)!;
    const add = (code: string, message: string) =>
      issues.push(
        issue(code, message, { ref: invoiceRef(a), rowNumber: index + 1 }),
      );
    const rejected = rejectPair(a, o);
    if (rejected) return add('MATCH_REJECTED', rejected);
    if (seen.has(a.id))
      return add(
        'DUPLICATE_ADJUSTING',
        `${matchInvoiceCode(a)}: được chọn hai lần`,
      );
    seen.add(a.id);
    if (adjusting.has(o.id))
      return add(
        'MATCH_REJECTED',
        `${matchInvoiceCode(o)}: đang được ghép vào hóa đơn khác trong cùng lượt`,
      );
    change.set(o.id, (change.get(o.id) ?? 0) + a.total_amount);
    return undefined;
  });
  // Cộng cả lô rồi mới so, để thứ tự điều chỉnh tăng, giảm trong lô không ảnh hưởng.
  for (const [id, amount] of change) {
    const original = invoices.get(id)!;
    const rest = original.effective_amount + amount;
    if (rest < -EPSILON)
      issues.push(
        issue(
          'OVER_ORIGINAL',
          `${matchInvoiceCode(original)}: tổng giảm vượt giá trị hóa đơn gốc ${vnd(-rest)}`,
          { ref: invoiceRef(original) },
        ),
      );
  }
  return issues;
}

/** Bỏ ghép phần tăng mà phần giảm còn lại lớn hơn hóa đơn gốc thì phải bỏ phần giảm trước. */
export const negativeOriginals = (rows: MatchInvoiceRow[]): FlowIssue[] =>
  rows
    .filter((row) => row.total_amount > 0 && row.effective_amount < -EPSILON)
    .map((row) =>
      issue(
        'OVER_ORIGINAL',
        `${matchInvoiceCode(row)}: phần giảm còn lại vượt giá trị hóa đơn gốc ${vnd(-row.effective_amount)}, hãy bỏ ghép hóa đơn điều chỉnh giảm trước`,
        { ref: invoiceRef(row) },
      ),
    );

/** Số dư sau lệnh của từng hóa đơn: tổng là giá trị sau điều chỉnh, đã dùng là đã thu/chi. */
export const matchBalances = (rows: MatchInvoiceRow[]): Balance[] =>
  rows.map((row) =>
    toBalance(invoiceRef(row), {
      total: row.effective_amount,
      used: row.paid_amount,
    }),
  );

/** Không chặn lệnh: tiền đã thu/chi nhiều hơn giá trị sau điều chỉnh. */
export const overpaidWarnings = (rows: MatchInvoiceRow[]): FlowIssue[] =>
  rows.flatMap((row) => {
    const over = row.paid_amount - row.effective_amount;
    if (over <= EPSILON || row.total_amount < 0) return [];
    return issue(
      'OVERPAID',
      `${matchInvoiceCode(row)}: đã ${row.direction === 'OUT' ? 'thu' : 'chi'} vượt ${vnd(over)}`,
      { severity: 'warning', ref: invoiceRef(row) },
    );
  });
