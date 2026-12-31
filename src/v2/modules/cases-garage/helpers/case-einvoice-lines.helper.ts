import { BadRequestException } from '@nestjs/common';
import {
  allocateToTotal,
  type SinvoiceDraftInput,
  type SinvoiceLineInput,
} from '@/v2/core/engines/sinvoice';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';
import { CaseOrigin } from '../entities/case-garage.enums';
import {
  einvoiceInsurerAmount,
  einvoiceTargetAmount,
  type EinvoiceCaseHeader,
  type EinvoiceSourceLine,
} from './case-einvoice-draft.helper';
import { internalPaidOf } from '../rules/internal-payment.rules';
import { DEFAULT_INSURANCE_VAT_RATE } from './case-native-quote.helper';

/**
 * Dòng hóa đơn nháp theo người mua (hàm thuần):
 * - Bảo hiểm: ghi chú + dòng dịch vụ đã trừ chiết khấu + dòng giảm trừ phần khách trả.
 * - Khách của xe bảo hiểm: một dòng mức khấu trừ, đã trừ nội bộ thanh toán.
 * - Khách không bảo hiểm: ghi chú + dòng dịch vụ đã trừ chiết khấu và nội bộ thanh toán.
 */

/** Thuế suất dùng khi cả phiếu KGara không có VAT: đã xuất hóa đơn thì luôn có thuế. */
const DEFAULT_VAT_RATE = DEFAULT_INSURANCE_VAT_RATE;
const HEADER_VAT_RATES = [5, 8, 10] as const;
const DEDUCTION_UNIT = 'Chiếc';
const INSURER_DEDUCTION_NAME =
  'GIẢM PHẦN KHÁCH HÀNG THANH TOÁN, KHẤU TRỪ, GIẢM TRỪ THEO QUY ĐỊNH CỦA BẢO HIỂM';

const n = (v: number | string | null | undefined) =>
  v == null || v === '' ? 0 : Number(v);
const text = (v: string | null | undefined) => v?.trim() || null;
const sum = (v: ReadonlyArray<number>) => v.reduce((s, x) => s + x, 0);
const vnd = (v: number) => `${Math.round(v).toLocaleString('vi-VN')} đ`;
const fail = (message: string): never => {
  throw new BadRequestException(message);
};

export type EinvoiceContent = Pick<
  SinvoiceDraftInput,
  'noteLine' | 'lines' | 'discountLine'
>;

/** Dòng ghi chú đầu bảng hàng. */
export function einvoiceNoteLine(h: EinvoiceCaseHeader): string {
  const plate = text(h.licensePlate);
  return `Sửa chữa xe${plate ? ` ${plate}` : ''}, QT ${h.caseCode}`;
}

function customerDeductionName(h: EinvoiceCaseHeader): string {
  const plate = text(h.licensePlate);
  return `MỨC KHẤU TRỪ VÀ GIẢM TRỪ THEO QUY ĐỊNH CỦA BẢO HIỂM CHO XE${plate ? ` ${plate}` : ''}, QT ${h.caseCode}`;
}

/** Tiền hàng trước thuế sau chiết khấu cả phiếu. */
const afterDiscountOf = (h: EinvoiceCaseHeader, linesBefore: number) =>
  h.quoteDetail?.goodsTotalAmount ??
  linesBefore - n(h.quoteDetail?.discountAmount);

/**
 * Thuế suất cho dòng để trống hoặc 0%. Phiếu KGara không ghi VAT ở dòng mà ở đầu phiếu, nên lấy theo đầu
 * phiếu; cả phiếu không có VAT thì 8%.
 */
function fallbackRate(
  h: EinvoiceCaseHeader,
  afterDiscount: number,
  anyLineHasVat: boolean,
): number {
  const vat = n(h.vatAmount);
  if (h.separateInvoiceLines && vat > 0)
    fail(
      'Dòng xuất hóa đơn chưa có VAT trong khi phiếu có thuế. Hãy nhập VAT cho từng dòng.',
    );
  if (anyLineHasVat || vat <= 0) return DEFAULT_VAT_RATE;
  const percent = afterDiscount > 0 ? (vat / afterDiscount) * 100 : 0;
  return (
    HEADER_VAT_RATES.find((r) => Math.abs(r - percent) < 0.05) ??
    fail(
      `Thuế trên phiếu (${vnd(vat)}) không khớp mức 5%, 8% hoặc 10%. Hãy nhập VAT cho từng dòng.`,
    )
  );
}

const MISSING_TAX_NAMES = 3;

/** Phiếu tạo ở ERP phải nhập thuế suất cho mọi hạng mục có tiền; không tự suy thuế như phiếu KGara. */
function assertTaxEntered(
  h: EinvoiceCaseHeader,
  paid: ReadonlyArray<EinvoiceSourceLine>,
): void {
  if (h.origin !== CaseOrigin.NATIVE) return;
  const missing = paid.filter((l) => n(l.taxRate) <= 0);
  if (!missing.length) return;
  const names = missing
    .slice(0, MISSING_TAX_NAMES)
    .map((l) => text(l.productName) ?? text(l.description) ?? 'chưa có tên');
  const rest = missing.length - names.length;
  fail(
    `Hạng mục chưa có thuế suất: ${names.join(', ')}${rest > 0 ? ` và ${rest} hạng mục khác` : ''}. Hãy nhập thuế suất trên phiếu rồi tạo lại.`,
  );
}

interface ServiceLines {
  lines: SinvoiceLineInput[];
  afterDiscount: number;
  /** Nội bộ thanh toán còn phải trừ vào hóa đơn của khách. */
  internalPaid: number;
  /** Có dòng được cộng thêm VAT mà tổng phiếu chưa tính. */
  vatAdded: boolean;
}

/**
 * Dòng dịch vụ: thành tiền trước thuế đã trừ chiết khấu dòng, rồi chia chiết khấu cả phiếu theo tỷ lệ.
 * Dòng hóa đơn riêng đã khớp tổng phiếu nên không trừ chiết khấu lần nữa. Dòng 0 đồng bị bỏ.
 */
function serviceLines(
  h: EinvoiceCaseHeader,
  source: ReadonlyArray<EinvoiceSourceLine>,
): ServiceLines {
  const paid = source
    .filter((l) => n(l.amountBeforeTax) > 0)
    .sort((a, b) => a.lineNumber - b.lineNumber);
  if (!paid.length)
    fail('Phiếu không có hạng mục nào có tiền để xuất hóa đơn.');
  assertTaxEntered(h, paid);
  const weights = paid.map((l) => n(l.amountBeforeTax));
  const linesBefore = sum(weights);
  const insured = einvoiceInsurerAmount(h) > 0;
  // Dòng hóa đơn riêng đã khớp số phải thu nên không trừ nội bộ thanh toán lần nữa.
  const internalPaid = h.separateInvoiceLines
    ? 0
    : internalPaidOf(h.quoteDetail);
  const afterDiscount = h.separateInvoiceLines
    ? linesBefore
    : afterDiscountOf(h, linesBefore) - (insured ? 0 : internalPaid);
  if (afterDiscount <= 0)
    fail('Tiền hàng sau chiết khấu bằng 0 nên không xuất được hóa đơn.');
  if (afterDiscount - linesBefore > paid.length + 1)
    fail(
      `Tổng các dòng (${vnd(linesBefore)}) nhỏ hơn tiền hàng trên phiếu (${vnd(afterDiscount)}). Hãy kiểm tra lại hạng mục.`,
    );
  const anyVat = paid.some((l) => n(l.taxRate) > 0);
  const fallback = paid.every((l) => n(l.taxRate) > 0)
    ? 0
    : fallbackRate(h, afterDiscount - (insured ? internalPaid : 0), anyVat);
  const before = allocateToTotal(weights, afterDiscount);
  const lines = paid
    .map((l, i): SinvoiceLineInput => {
      const taxRate = n(l.taxRate) > 0 ? n(l.taxRate) : fallback;
      return {
        itemCode: text(l.productCode),
        itemName:
          text(l.productName) ?? text(l.description) ?? `Hạng mục ${i + 1}`,
        unitName: text(l.unitName),
        quantity: n(l.quantity) > 0 ? n(l.quantity) : 1,
        amountBeforeTax: before[i],
        amountWithTax: before[i] + Math.round((before[i] * taxRate) / 100),
        taxRate,
      };
    })
    .filter((l) => l.amountBeforeTax > 0);
  return {
    lines,
    afterDiscount,
    internalPaid,
    vatAdded: fallback > 0 && (anyVat || n(h.vatAmount) <= 0),
  };
}

/** Lệch vài đồng do làm tròn: rải mỗi dòng 1 đồng vào tiền thuế, dòng lớn trước. Lệch nhiều thì 400. */
function settleRounding(
  lines: SinvoiceLineInput[],
  total: number,
  target: number,
  who: string,
): SinvoiceLineInput[] {
  const diff = Math.round(target) - total;
  if (Math.abs(diff) > lines.length + 2)
    fail(
      `Tổng hóa đơn ${vnd(total)} khác ${who} trên phiếu ${vnd(target)}. Hãy kiểm tra VAT các dòng, chiết khấu và phần khấu trừ.`,
    );
  const order = lines
    .map((l, i) => ({ i, v: l.amountBeforeTax }))
    .sort((a, b) => b.v - a.v)
    .map((x) => x.i);
  const out = lines.map((l) => ({ ...l }));
  for (let k = 0; k < Math.abs(diff); k++)
    out[order[k % order.length]].amountWithTax += Math.sign(diff);
  return out;
}

const totalOf = (lines: ReadonlyArray<SinvoiceLineInput>) =>
  sum(lines.map((l) => l.amountWithTax));

export function buildEinvoiceContent(
  h: EinvoiceCaseHeader,
  role: EinvoiceBuyerRole,
  source: ReadonlyArray<EinvoiceSourceLine>,
): EinvoiceContent {
  const service = serviceLines(h, source);
  const target = einvoiceTargetAmount(h, role);

  if (einvoiceInsurerAmount(h) <= 0) {
    return {
      noteLine: einvoiceNoteLine(h),
      lines: service.vatAdded
        ? service.lines
        : settleRounding(
            service.lines,
            totalOf(service.lines),
            target,
            'tổng tiền',
          ),
      discountLine: null,
    };
  }

  const rates = [...new Set(service.lines.map((l) => l.taxRate))];
  if (rates.length > 1)
    fail(
      `Phiếu bảo hiểm có nhiều mức VAT (${rates.join('%, ')}%) nên không tách được phần khấu trừ. Hãy đưa các dòng về cùng một mức.`,
    );
  const taxRate = rates[0] ?? DEFAULT_VAT_RATE;
  const q = h.quoteDetail;
  const deduction = Math.max(
    0,
    Math.round(
      service.afterDiscount -
        (q?.afterPenaltyAmount ??
          service.afterDiscount - n(q?.deductibleAmount) - n(q?.penaltyAmount)),
    ),
  );
  const deductionLine = (
    itemName: string,
    amount = deduction,
  ): SinvoiceLineInput => ({
    itemCode: null,
    itemName,
    unitName: DEDUCTION_UNIT,
    quantity: 1,
    amountBeforeTax: amount,
    amountWithTax: amount + Math.round((amount * taxRate) / 100),
    taxRate,
  });
  // Phiếu không có VAT ở đâu cả thì số trên phiếu chưa thuế: hóa đơn cộng thêm thuế, không đối chiếu.
  const settle = (lines: SinvoiceLineInput[], total: number, who: string) =>
    n(h.vatAmount) > 0 ? settleRounding(lines, total, target, who) : lines;

  if (role === EinvoiceBuyerRole.CUSTOMER) {
    const customerPays = deduction - Math.round(service.internalPaid);
    if (customerPays <= 0)
      fail(
        'Phiếu không có phần khấu trừ nên không tạo được hóa đơn cho khách.',
      );
    const lines = [deductionLine(customerDeductionName(h), customerPays)];
    return {
      noteLine: null,
      lines: settle(lines, totalOf(lines), 'phần khách trả'),
      discountLine: null,
    };
  }
  const discountLine =
    deduction > 0 ? deductionLine(INSURER_DEDUCTION_NAME) : null;
  return {
    noteLine: einvoiceNoteLine(h),
    lines: settle(
      service.lines,
      totalOf(service.lines) - (discountLine?.amountWithTax ?? 0),
      'phần bảo hiểm trả',
    ),
    discountLine,
  };
}
