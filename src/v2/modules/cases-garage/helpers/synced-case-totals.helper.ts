import type { EntityManager } from 'typeorm';
import type { CaseQuoteInputDto } from '../dto/case-quote-input.dto';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import type { CaseQuoteDetail } from '../entities/case-quote-detail.type';
import {
  internalPaidOf,
  isInternalPaymentApplied,
} from '../rules/internal-payment.rules';
import { CaseStatus } from '../entities/case-garage.enums';
import { recognizeResult } from '../rules/case-money.rules';
import {
  nativeQuoteColumns,
  priceNativeQuote,
  type NativeQuote,
  type QuoteLineAmounts,
} from './case-native-quote.helper';
import { findDefaultVatRate } from '@/v2/modules/vat-rate-settings/helpers/vat-rate.helper';
import { isLineDeleted, markOverrides } from './case-override.helper';
import { CASE_OVERRIDABLE_KEYS } from './case-override.keys';

const n = (v: unknown) => Number(v ?? 0) || 0;
const money = (v: number | null) => (v === null ? null : v.toFixed(2));

/** Field báo giá làm đổi tổng, thuế hoặc phần chia BH/khách; field khác (hoa hồng GĐV, địa chỉ...) thì không. */
const QUOTE_MONEY_KEYS = [
  'isInsuranceVehicle',
  'wantsInvoice',
  'insuranceSplitWithTax',
  'insurerReceivableAmount',
  'deductibleAmount',
  'penaltyAmount',
  'discountRate',
  'discountAmount',
  'generalCommissionAmount',
] as const satisfies ReadonlyArray<keyof CaseQuoteInputDto>;

export const isQuoteMoneyChange = (
  quote: CaseQuoteInputDto | null | undefined,
): boolean =>
  quote === null ||
  (quote !== undefined && QUOTE_MONEY_KEYS.some((k) => quote[k] !== undefined));

const carriesVat = (quote: CaseQuoteDetail | null): boolean =>
  quote?.wantsInvoice ?? quote?.hasVatInvoice ?? false;

const hasTaxedLine = (lines: ReadonlyArray<QuoteLineAmounts>): boolean =>
  lines.some(
    (l) => Math.abs(n(l.amountWithTax) - n(l.amountBeforeTax)) > 0.005,
  );

/**
 * KGara thường để mọi dòng 0% và ghi thuế ở đầu phiếu. Phiếu còn tính thuế mà không dòng nào có thuế thì
 * lấy thuế suất đầu phiếu của nguồn, để tính lại không làm mất VAT.
 */
function withHeaderVat(
  lines: ReadonlyArray<QuoteLineAmounts>,
  header: Pick<CaseGarage, 'sourceSnapshot' | 'quoteDetail'>,
): ReadonlyArray<QuoteLineAmounts> {
  const vat = n(header.sourceSnapshot?.vatAmount);
  const beforeVat = n(header.sourceSnapshot?.totalAmountWithTax) - vat;
  if (
    hasTaxedLine(lines) ||
    vat <= 0 ||
    beforeVat <= 0 ||
    !carriesVat(header.quoteDetail)
  )
    return lines;
  // KGara làm tròn tiền thuế: đưa về thuế suất hai chữ số thập phân.
  const rate = Math.round((vat / beforeVat) * 10000) / 10000;
  return lines.map((l) => ({
    ...l,
    amountWithTax: n(l.amountBeforeTax) * (1 + rate),
  }));
}

/**
 * Phần tổng mà KGara không chia cho bên nào (thường là hoa hồng chung đã trừ khỏi phần khách trả): giữ nguyên,
 * không cộng lại vào phần khách. Phiếu đã theo cách Nội bộ thanh toán thì chính khoản đó đã trừ ở `priceNativeQuote`,
 * không trừ lần hai.
 */
function unassignedBySource(
  snapshot: Record<string, unknown>,
  quote: CaseQuoteDetail | null,
): number {
  if (snapshot?.customerReceivableAmount == null) return 0;
  const gap =
    n(snapshot.totalAmountWithTax) -
    n(snapshot.customerReceivableAmount) -
    n(snapshot.insurerReceivableAmount);
  if (gap <= 1) return 0;
  const source = snapshot.quoteDetail as CaseQuoteDetail | null | undefined;
  const isGeneral = Math.abs(gap - n(source?.generalCommissionAmount)) <= 1;
  return isInternalPaymentApplied(quote) && isGeneral ? 0 : gap;
}

export interface RecomputeSyncedOptions {
  /** Chỉ đổi báo giá: giữ chi phí đang lưu (chi phí KGara lấy từ lãi gộp, không suy được từ dòng). */
  keepCost?: boolean;
  /** Nội bộ thanh toán trên báo giá trước khi sửa, đang nằm trong chi phí đã sửa đè. */
  previousGeneral?: number;
}

/** Chi phí đang lưu, đổi phần nội bộ thanh toán cũ sang số mới. Chưa hoàn thành thì chi phí chưa ghi nhận. */
function keptCost(header: CaseGarage, previousGeneral?: number): number {
  const cost = n(header.cost);
  if (
    header.status !== CaseStatus.COMPLETED ||
    !isInternalPaymentApplied(header.quoteDetail)
  )
    return cost;
  const inCost = header.overrides?.cost
    ? n(previousGeneral)
    : n(header.kgaraCommissionAmount);
  return cost - inCost + internalPaidOf(header.quoteDetail);
}

/**
 * KGara đã ngừng: dòng hoặc báo giá của phiếu đồng bộ sửa trên v2 thì tổng, thuế, phần bảo hiểm trả và
 * khách trả tính như phiếu nhập tay, ghi vào cột hiệu lực và đánh dấu `overrides`. Nếu KGara bật lại, sync
 * qua V1 không ghi đè các số này. `paidAmount`/`outstandingAmount` do người gọi tính lại sau (theo tổng mới).
 */
export async function recomputeSyncedCaseTotals(
  m: EntityManager,
  caseId: string,
  options: RecomputeSyncedOptions = {},
): Promise<void> {
  const header = await m.findOne(CaseGarage, { where: { id: caseId } });
  if (!header || header.origin !== CaseOrigin.KGARA_SYNC) return;
  const lines = await m.find(CaseLineGarage, { where: { caseId } });
  const live = lines.filter(
    (l) => !l.externalDeletedAt && !isLineDeleted(l.overrides ?? {}),
  );
  // Phiếu chưa có dòng nào thì không có gì để tính: giữ số đang lưu, và chưa coi là theo cách Nội bộ thanh toán.
  if (options.keepCost && !live.length) {
    if (isInternalPaymentApplied(header.quoteDetail))
      await m.update(CaseGarage, { id: caseId }, {
        quoteDetail: { ...header.quoteDetail, internalPaymentApplied: false },
      } as never);
    return;
  }

  const quote = header.quoteDetail as NativeQuote | null;
  const p = priceNativeQuote(
    withHeaderVat(live, header),
    quote && {
      ...quote,
      // Chưa chọn "Xuất hóa đơn" mà dòng đã nhập thuế thì vẫn tính thuế (web không gửi lại lựa chọn này).
      insuranceSplitWithTax:
        quote.insuranceSplitWithTax ??
        quote.wantsInvoice ??
        (carriesVat(quote) || hasTaxedLine(live)),
    },
    {
      checkInternal: options.keepCost === true,
      defaultVatRate: await findDefaultVatRate(m, header.completedAt),
    },
  );
  const cost =
    options.keepCost && header.cost != null
      ? keptCost(header, options.previousGeneral)
      : p.cost;
  const result = recognizeResult(header.status, p.afterDiscount, cost);
  const fields: Record<string, unknown> = {
    totalAmountWithTax: money(p.totalWithTax),
    vatAmount: money(p.vat),
    insurerReceivableAmount: money(p.insurer),
    customerReceivableAmount: money(
      Math.max(
        0,
        p.customer - unassignedBySource(header.sourceSnapshot, quote),
      ),
    ),
    revenue: money(result.revenue),
    cost: money(result.cost),
    profit: money(result.profit),
  };
  if (quote) {
    fields.quoteDetail = nativeQuoteColumns(
      quote,
      p,
      header.status,
      header.customerPhone ?? quote.customerPhone,
    ).quoteDetail;
  }
  const overrides = markOverrides(
    fields,
    header.sourceSnapshot,
    header.overrides,
    CASE_OVERRIDABLE_KEYS,
  );
  await m.update(CaseGarage, { id: caseId }, {
    ...fields,
    overrides,
  } as never);
}
