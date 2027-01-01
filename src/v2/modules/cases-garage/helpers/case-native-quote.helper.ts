import { BadRequestException } from '@nestjs/common';
import type { CaseQuoteInputDto } from '../dto/case-quote-input.dto';
import { CaseStatus } from '../entities/case-garage.enums';
import type { CaseQuoteDetail } from '../entities/case-quote-detail.type';
import {
  assertInternalPaymentWithinCustomer,
  internalPaidOf,
} from '../rules/internal-payment.rules';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const money = (v: number | null) => (v === null ? null : v.toFixed(2));

/** Field người dùng nhập (khớp `CaseQuoteInputDto`); phần còn lại của `CaseQuoteDetail` do server tính. */
export const NATIVE_QUOTE_INPUT_KEYS = [
  'customerAddress',
  'taxCode',
  'driverName',
  'engineNumber',
  'odometerKm',
  'previousOdometerKm',
  'isInsuranceVehicle',
  'insurerName',
  'wantsInvoice',
  'insuranceSplitWithTax',
  'insurerReceivableAmount',
  'deductibleAmount',
  'penaltyAmount',
  'discountRate',
  'discountAmount',
  'insurerCommissionAmount',
  'assessorName',
  'brokerCommissionAmount',
  'brokerName',
  'generalCommissionAmount',
  'externalPartsCost',
  'outsourceLaborCost',
] as const satisfies ReadonlyArray<keyof CaseQuoteInputDto>;

/** Đầu phiếu báo giá đang lưu của phiếu NATIVE: `CaseQuoteDetail` cộng BH trả (ở `quote_detail`). */
export type NativeQuote = CaseQuoteDetail & {
  insurerReceivableAmount: number | null;
};

const EMPTY_QUOTE: NativeQuote = {
  customerAddress: null,
  customerPhone: null,
  taxCode: null,
  driverName: null,
  engineNumber: null,
  odometerKm: null,
  previousOdometerKm: null,
  isInsuranceVehicle: false,
  insurerName: null,
  hasVatInvoice: false,
  goodsTotalAmount: null,
  preTaxAmount: null,
  totalPayableAmount: null,
  discountRate: null,
  discountAmount: null,
  deductibleAmount: null,
  penaltyAmount: null,
  afterPenaltyAmount: null,
  generalCommissionAmount: null,
  insurerCommissionAmount: null,
  assessorName: null,
  brokerCommissionAmount: null,
  brokerName: null,
  externalPartsCost: null,
  outsourceLaborCost: null,
  insurerReceivableAmount: null,
};

/**
 * Gộp phần nhập vào bản đang lưu. `input` không gửi: giữ nguyên; `null`: xóa cả nhóm.
 * Trong nhóm: field không gửi giữ nguyên, `null` là xóa.
 */
export function mergeNativeQuote(
  prev: NativeQuote | CaseQuoteDetail | null | undefined,
  input: CaseQuoteInputDto | null | undefined,
): NativeQuote | null {
  if (input === undefined) return (prev as NativeQuote | null) ?? null;
  if (input === null) return null;
  const next: Record<string, unknown> = { ...EMPTY_QUOTE, ...(prev ?? {}) };
  for (const key of NATIVE_QUOTE_INPUT_KEYS) {
    if (input[key] !== undefined) next[key] = input[key];
  }
  // Lưu có gửi Nội bộ thanh toán: từ đây phiếu tính theo cách mới (phiếu cũ chưa lưu lại thì giữ số cũ).
  if (input.generalCommissionAmount !== undefined)
    next.internalPaymentApplied = true;
  // Đang chiết khấu theo % thì số tiền đang lưu là số suy ra: đổi hoặc bỏ % mà không gửi số tiền thì bỏ số cũ.
  if (
    n(prev?.discountRate) > 0 &&
    input.discountRate !== undefined &&
    input.discountAmount === undefined
  )
    next.discountAmount = null;
  next.isInsuranceVehicle = next.isInsuranceVehicle === true;
  // Tên bên bảo hiểm chỉ có nghĩa với xe bảo hiểm; chuỗi rỗng coi như chưa nhập.
  const insurer =
    typeof next.insurerName === 'string' ? next.insurerName.trim() : '';
  next.insurerName = next.isInsuranceVehicle && insurer ? insurer : null;
  return next as unknown as NativeQuote;
}

/** Số tiền của dòng còn hiệu lực dùng để tính phiếu. */
export interface QuoteLineAmounts {
  amountBeforeTax?: string | number | null;
  amountWithTax?: string | number | null;
  partsCost?: string | number | null;
}

export interface NativeQuotePricing {
  preTax: number;
  discount: number;
  /** Sau chiết khấu = doanh thu (chiết khấu là giảm trừ doanh thu, không phải chi phí). */
  afterDiscount: number;
  /** Số phải thu (bảo hiểm + khách), không gồm nội bộ thanh toán. */
  totalWithTax: number;
  vat: number;
  insurer: number;
  customer: number;
  afterPenalty: number | null;
  /** Giá vốn dòng + chi phí ngoài phiếu + hoa hồng (cả HH chung), khớp chi phí phiếu KGara. */
  cost: number;
  generalCommission: number;
  /** Nội bộ thanh toán đã trừ khỏi phần khách trả trước thuế. */
  internalPaid: number;
}

/** Trường bảo hiểm chỉ hợp lệ khi là xe bảo hiểm; hoa hồng GĐV nhập được cho mọi xe. */
const INSURANCE_ONLY = [
  'insurerReceivableAmount',
  'deductibleAmount',
  'penaltyAmount',
] as const;

/** Cờ tính thuế phần chia bảo hiểm/khách; chưa chọn thì theo "Khách muốn xuất hóa đơn". */
export const resolveInsuranceSplitWithTax = (
  q: Pick<NativeQuote, 'insuranceSplitWithTax' | 'wantsInvoice'>,
): boolean => q.insuranceSplitWithTax ?? q.wantsInvoice === true;

/**
 * Xe bảo hiểm: BH trả = sau chế tài × (1 + thuế), tổng = sau chiết khấu × (1 + thuế),
 * khách trả phần còn lại (miễn thường + chế tài − nội bộ thanh toán, có thuế). Không tính thuế thì thuế = 0.
 * Thuế lấy theo VAT bình quân của dòng; dòng không có VAT thì dùng mức mặc định
 * đang cài (`vat_rate_settings`).
 */
function splitInsurance(
  q: NativeQuote,
  preTax: number,
  withTax: number,
  afterDiscount: number,
  afterPenalty: number,
  internalPaid: number,
  defaultVatRate: number | null,
): { totalWithTax: number; insurer: number } {
  if (!resolveInsuranceSplitWithTax(q)) {
    return {
      totalWithTax: r2(afterDiscount - internalPaid),
      insurer: afterPenalty,
    };
  }
  const lineRatio = preTax > 0 ? withTax / preTax : 1;
  if (lineRatio <= 1 && defaultVatRate === null)
    throw new BadRequestException(
      'Chưa cài đặt thuế suất VAT mặc định. Hãy thêm ở Thiết lập chung, Thuế suất VAT.',
    );
  const ratio = lineRatio > 1 ? lineRatio : 1 + n(defaultVatRate) / 100;
  return {
    totalWithTax: r2((afterDiscount - internalPaid) * ratio),
    insurer: r2(afterPenalty * ratio),
  };
}

export interface PriceQuoteOptions {
  /**
   * Nội bộ thanh toán vượt phần khách trả thì 400. Tắt khi chỉ đổi dòng hoặc trạng thái: web lưu từng dòng rồi mới tới
   * báo giá nên giữa chừng phần khách trả có thể nhỏ tạm thời, lúc đó chỉ trừ tới hết phần khách trả.
   */
  checkInternal?: boolean;
  /** Thuế suất (%) cho xe bảo hiểm có tính thuế mà các dòng không có VAT; lấy từ `findDefaultVatRate`. */
  defaultVatRate?: number | null;
}

/**
 * Tính tiền phiếu NATIVE từ dòng và đầu phiếu báo giá. Không có báo giá thì như cách tính cũ
 * (tổng các dòng). Sai luật thì 400.
 */
export function priceNativeQuote(
  lines: ReadonlyArray<QuoteLineAmounts>,
  quote: NativeQuote | null,
  { checkInternal = true, defaultVatRate = null }: PriceQuoteOptions = {},
): NativeQuotePricing {
  const preTax = r2(lines.reduce((s, l) => s + n(l.amountBeforeTax), 0));
  const withTax = r2(lines.reduce((s, l) => s + n(l.amountWithTax), 0));
  const partsCost = r2(lines.reduce((s, l) => s + n(l.partsCost), 0));
  const q = quote ?? EMPTY_QUOTE;
  if (!q.isInsuranceVehicle) {
    const bad = INSURANCE_ONLY.filter((k) => n(q[k]) > 0);
    if (bad.length)
      throw new BadRequestException(
        `Chỉ xe bảo hiểm mới nhập được: ${bad.join(', ')}.`,
      );
  }
  const discount =
    n(q.discountRate) > 0
      ? r2((preTax * n(q.discountRate)) / 100)
      : r2(n(q.discountAmount));
  if (discount > preTax)
    throw new BadRequestException(
      'Chiết khấu cả phiếu vượt thành tiền trước thuế.',
    );
  const afterDiscount = r2(preTax - discount);
  const afterPenalty = q.isInsuranceVehicle
    ? Math.max(
        0,
        r2(afterDiscount - n(q.deductibleAmount) - n(q.penaltyAmount)),
      )
    : null;
  const customerPreTax = r2(afterDiscount - (afterPenalty ?? 0));
  if (checkInternal)
    assertInternalPaymentWithinCustomer(internalPaidOf(q), customerPreTax);
  const internalPaid = Math.min(internalPaidOf(q), customerPreTax);
  /** Tiền trước thuế thực thu: thuế chỉ tính trên phần này. */
  const collectable = r2(afterDiscount - internalPaid);
  const { totalWithTax, insurer } =
    afterPenalty === null
      ? {
          // Chia chiết khấu theo tỷ lệ từng dòng nên dòng khác thuế suất vẫn đúng VAT.
          totalWithTax:
            preTax > 0 ? r2((withTax * collectable) / preTax) : withTax,
          insurer: 0,
        }
      : splitInsurance(
          q,
          preTax,
          withTax,
          afterDiscount,
          afterPenalty,
          internalPaid,
          defaultVatRate,
        );
  const generalCommission = r2(n(q.generalCommissionAmount));
  return {
    preTax,
    discount,
    afterDiscount,
    totalWithTax,
    vat: r2(totalWithTax - collectable),
    insurer,
    customer: r2(totalWithTax - insurer),
    afterPenalty,
    cost: r2(
      partsCost +
        n(q.externalPartsCost) +
        n(q.outsourceLaborCost) +
        n(q.brokerCommissionAmount) +
        n(q.insurerCommissionAmount) +
        generalCommission,
    ),
    generalCommission,
    internalPaid,
  };
}

export interface NativeQuoteColumns {
  quoteDetail: NativeQuote | null;
  vatAmount: string | null;
  insurerReceivableAmount: string | null;
  customerReceivableAmount: string | null;
  kgaraCommissionAmount: string;
}

/**
 * Cột lưu trên `cases_garage` từ báo giá đã tính. Không có báo giá thì để trống như trước.
 * HH chung chỉ ghi khi Hoàn thành, như phiếu KGara (`getCaseCommissions`).
 */
export function nativeQuoteColumns(
  quote: NativeQuote | null,
  p: NativeQuotePricing,
  status: CaseStatus,
  customerPhone: string | null | undefined,
): NativeQuoteColumns {
  const general = status === CaseStatus.COMPLETED ? p.generalCommission : 0;
  if (!quote) {
    return {
      quoteDetail: null,
      vatAmount: null,
      insurerReceivableAmount: null,
      customerReceivableAmount: null,
      kgaraCommissionAmount: general.toFixed(2),
    };
  }
  return {
    quoteDetail: {
      ...quote,
      customerPhone: customerPhone ?? null,
      hasVatInvoice: p.vat > 0,
      preTaxAmount: p.preTax,
      discountAmount: p.discount || null,
      goodsTotalAmount: p.afterDiscount,
      totalPayableAmount: p.totalWithTax,
      afterPenaltyAmount: p.afterPenalty,
    },
    vatAmount: money(p.vat),
    insurerReceivableAmount: money(p.insurer),
    customerReceivableAmount: money(p.customer),
    kgaraCommissionAmount: general.toFixed(2),
  };
}
