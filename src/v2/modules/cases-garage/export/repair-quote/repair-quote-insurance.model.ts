import { internalPaidOf } from '../../rules/internal-payment.rules';
import type { CaseDetail } from '../../services/case-detail-query.service';
import type { RepairQuoteGroup, RepairQuoteRow } from './repair-quote.model';
import { buildQuotePayments } from './repair-quote-payment.model';

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const num = (value: number | null | undefined) => value ?? 0;

/** Số tiền một bên trả. */
export interface QuotePartyAmounts {
  preTax: number;
  tax: number;
  afterTax: number;
}

export interface InsuranceQuoteRow extends RepairQuoteRow {
  /** KHTT: phần khách trả, trước thuế. */
  customerAmount: number;
  /** BHTT: phần bảo hiểm trả, trước thuế. */
  insurerAmount: number;
  /** Đơn giá XHĐ của Quyết toán lệnh: tiền dòng sau giảm giá cả phiếu. */
  invoiceAmount: number;
}

/**
 * Chia tiền theo bên trả, dùng cho báo giá xe bảo hiểm và Quyết toán lệnh (mọi xe). Xe thường: khách trả toàn bộ, bảo
 * hiểm bằng 0. Khách trả và bảo hiểm trả lấy theo số đã lưu của phiếu (sau thuế), đổi về
 * trước thuế theo thuế suất bình quân của phiếu, rồi chia cho từng dòng theo tỷ lệ. Cùng công thức với bản in A4
 * phía web (`garageInsuranceSettlementPrint.helper.ts`). Dòng dịch vụ đứng trước, phụ tùng sau, STT đánh liền.
 */
export function buildRepairQuoteInsurance(
  record: CaseDetail,
  model: { services: RepairQuoteGroup; parts: RepairQuoteGroup },
) {
  const quote = record.quoteDetail;
  const source = [...model.services.rows, ...model.parts.rows];
  const amount = r2(source.reduce((s, row) => s + row.afterDiscount, 0));
  const totalWithTax = record.totalAmountWithTax ?? amount;
  const tax = num(record.vatAmount);
  const preTax = r2(totalWithTax - tax);
  const ratio = preTax > 0 ? totalWithTax / preTax : 1;
  const insured = Boolean(quote?.isInsuranceVehicle);
  const insurerAfterTax = insured ? num(record.insurerReceivableAmount) : 0;
  const insurerPreTax = r2(insurerAfterTax / ratio);
  const insurer: QuotePartyAmounts = {
    preTax: insurerPreTax,
    tax: r2(insurerAfterTax - insurerPreTax),
    afterTax: insurerAfterTax,
  };
  const customer: QuotePartyAmounts = {
    preTax: r2(preTax - insurer.preTax),
    tax: r2(tax - insurer.tax),
    afterTax: r2(totalWithTax - insurerAfterTax),
  };
  // Nội bộ thanh toán không có thuế và không nằm trong tổng phải thu của phiếu.
  const internalPaid = internalPaidOf(quote);
  const share = (row: RepairQuoteRow, partyPreTax: number) =>
    amount > 0 ? r2((row.afterDiscount * partyPreTax) / amount) : 0;
  // Dòng không có thuế suất thì hiện mức bình quân của phiếu; xe thường đã khai thuế ở dòng khác thì dòng đó là 0%.
  const rate =
    !insured && source.some((row) => row.taxRate)
      ? 0
      : r2((ratio - 1) * 100) || null;
  const rows: InsuranceQuoteRow[] = source.map((row, index) => ({
    ...row,
    stt: index + 1,
    taxRate: row.taxRate ?? rate,
    customerAmount: share(row, customer.preTax),
    insurerAmount: share(row, insurer.preTax),
    invoiceAmount: share(row, r2(preTax + internalPaid)),
  }));
  const discountAmount = num(quote?.discountAmount);
  const base = num(quote?.preTaxAmount) || amount;
  return {
    insurerName: insured ? (quote?.insurerName ?? record.payerName ?? '') : '',
    rows,
    totals: { amount, tax, total: r2(amount + tax) },
    adjustments: {
      discountRate:
        // KGara lưu tỷ lệ 0 khi giảm giá bằng số tiền: suy tỷ lệ từ số tiền.
        quote?.discountRate ||
        (base > 0 ? r2((discountAmount / base) * 100) : 0),
      deductible: num(quote?.deductibleAmount),
      penalty: num(quote?.penaltyAmount),
      internalPromotion: 0,
    },
    split: {
      internal: { preTax: internalPaid, tax: 0, afterTax: internalPaid },
      customer,
      insurer,
      total: {
        preTax: r2(preTax + internalPaid),
        tax,
        afterTax: r2(totalWithTax + internalPaid),
      },
    } satisfies Record<string, QuotePartyAmounts>,
    /** Đã TT, Còn phải TT, Thu dư in dưới dòng Tổng cộng của bảng chia. */
    payments: buildQuotePayments({
      insured,
      due: {
        customer: customer.afterTax,
        insurer: insurer.afterTax,
        total: totalWithTax,
      },
      paid: num(record.paidAmount),
      payerCollection: record.payerCollection,
    }),
  };
}

export type RepairQuoteInsurance = ReturnType<typeof buildRepairQuoteInsurance>;
