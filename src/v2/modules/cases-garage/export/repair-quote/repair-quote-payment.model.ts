import type { CasePayerMoneySplit } from '../../rules/case-receivable-ledger.rules';
import { MONEY_TOLERANCE } from '../../rules/case-money.rules';

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Đã TT, Còn phải TT, Thu dư của một bên hoặc cả phiếu; không bao giờ âm. */
export interface QuotePayment {
  paid: number;
  remaining: number;
  over: number;
}

/** Bên là null khi phiếu đã thu mà không biết chắc bên nào trả: chỉ in số cả phiếu. */
export interface QuotePayments {
  customer: QuotePayment | null;
  insurer: QuotePayment | null;
  total: QuotePayment;
}

export interface QuotePaymentInput {
  insured: boolean;
  /** Số phải trả đang in ở dòng Tổng cộng. */
  due: { customer: number; insurer: number; total: number };
  paid: number;
  payerCollection?: CasePayerMoneySplit | null;
}

/** Tính trên một số tổng: thu quá thì còn lại bằng 0, phần quá là thu dư. */
export const wholePayment = (due: number, paid: number): QuotePayment => ({
  paid,
  remaining: r2(Math.max(due - paid, 0)),
  over: r2(Math.max(paid - Math.max(due, 0), 0)),
});

/**
 * Quyết toán lệnh xe thường: Nội bộ thanh toán coi là tiền đã trả. Khoản này vốn đã trừ khỏi Tổng cộng nên cộng lại
 * vào cả Tổng cộng và Đã TT; Còn phải TT và Thu dư không đổi. Cùng quy tắc với `garageInternalPaidAsPayment` phía web.
 */
export const internalPaidAsPayment = <
  T extends { internalPaid: number; total: number; paid: number },
>(
  totals: T,
): T => ({
  ...totals,
  internalPaid: 0,
  total: r2(totals.total + totals.internalPaid),
  paid: r2(totals.paid + totals.internalPaid),
});

const near = (a: number, b: number) => Math.abs(a - b) <= MONEY_TOLERANCE;

/**
 * Tiền đã trả theo từng bên. Cùng quy tắc với bản in A4 phía web (`garageCasePrintPayment.helper.ts`), sửa một
 * bên phải sửa bên kia. Xe thường: khách trả toàn bộ. Xe bảo hiểm: theo sổ công nợ khi số phải thu từng bên
 * khớp số đang in, vì người trả ghi trên phiếu thu cũ có thể sai.
 */
export function buildQuotePayments({
  insured,
  due,
  paid,
  payerCollection,
}: QuotePaymentInput): QuotePayments {
  const total = wholePayment(due.total, paid);
  if (!insured) return { customer: total, insurer: wholePayment(0, 0), total };
  if (paid === 0)
    return {
      customer: wholePayment(due.customer, 0),
      insurer: wholePayment(due.insurer, 0),
      total,
    };
  if (
    !payerCollection ||
    !near(payerCollection.customer.due, due.customer) ||
    !near(payerCollection.insurer.due, due.insurer)
  )
    return { customer: null, insurer: null, total };
  const { customer, insurer } = payerCollection;
  return {
    customer: {
      paid: customer.paid,
      remaining: customer.outstanding,
      over: customer.overCollected,
    },
    insurer: {
      paid: insurer.paid,
      remaining: insurer.outstanding,
      over: insurer.overCollected,
    },
    total: {
      paid,
      remaining: r2(customer.outstanding + insurer.outstanding),
      over: r2(customer.overCollected + insurer.overCollected),
    },
  };
}

/** Dòng Thu dư chỉ in khi làm tròn đồng vẫn còn dư. */
export const hasOverPayment = (payment: QuotePayment) =>
  Math.round(payment.over) > 0;
