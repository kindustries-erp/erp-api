import { ojHasInvoiceOf } from '../rules/case-oj-debt.rules';
import type { CaseListItem } from '../dto/case-list.types';
import type { CaseGarage } from '../entities/case-garage.entity';
import {
  generalCommissionInCost,
  unassignedGeneralCommission,
} from '../rules/case-commission.rules';
import {
  debtAgeDays,
  marginPercent,
  resolveCollection,
  resolvePayable,
} from '../rules/case-money.rules';
import { resolveLedgerCollection } from '../rules/case-receivable-ledger.rules';
import {
  CaseSettlementSums,
  resolveReadWarnings,
} from '../rules/case-settlement.rules';
import {
  type CaseVoucherRow,
  resolveVoucherWarnings,
} from '../rules/case-voucher-warning.rules';
import type { CaseLineSplit } from './case-line-amount.sql';
import type { CasePayableSplit } from '../legacy-source/legacy-case-payable-breakdown.sql';
import type { CaseLinkCounts } from './case-list.mapper';
import { toCaseResponse } from './case-response.mapper';

export interface CaseCategoryRef {
  id: string;
  code: string | null;
  name: string | null;
}

export interface CaseListExtras {
  settlement?: CaseSettlementSums;
  links?: CaseLinkCounts;
  category?: CaseCategoryRef | null;
  branchName?: string | null;
  /** Phiếu thu chi (chưa xóa mềm) của vụ việc, cho cảnh báo phiếu thu chi. */
  vouchers?: readonly CaseVoucherRow[];
  /** Id phiếu OJ đã gắn hóa đơn đầu ra còn hiệu lực. */
  ojInvoicedIds?: ReadonlySet<string>;
  /** Tiền phụ tùng/dịch vụ của dòng còn hiệu lực; không có thì null. */
  lineSplit?: CaseLineSplit | null;
  /** Tách số phải trả theo bút toán KGara; không có bút toán thì null. */
  payableSplit?: CasePayableSplit | null;
  /** Thời điểm tính tuổi nợ; mặc định là lúc gọi. */
  now?: Date;
}

const num = (v: number | string | null | undefined): number | null =>
  v == null || v === '' ? null : Number(v);

/** Tiền chưa thuế sau chiết khấu, cùng công thức với `PRE_TAX_AMOUNT_SQL`. */
const preTaxOf = (total: number | null, vat: number | null): number | null =>
  total === null ? null : Math.round((total - (vat ?? 0)) * 100) / 100;

/** Header v2 + số liệu dẫn xuất (cấn trừ, hóa đơn liên kết, biên lợi nhuận, cảnh báo) → dòng danh sách. */
export function toCaseListItem(
  c: CaseGarage,
  x: CaseListExtras = {},
): CaseListItem {
  const { services: _services, ...base } = toCaseResponse(c);
  const collection = resolveLedgerCollection(
    c.status,
    base.totalAmountWithTax,
    x.settlement?.receipts ?? 0,
    x.settlement?.ledger,
  );
  const commissionPaid = x.settlement?.commissionPaid ?? 0;
  const supplierExcess = x.settlement?.supplierExcess ?? 0;
  const payable = resolvePayable(
    base.cost,
    (x.settlement?.payments ?? 0) + commissionPaid - supplierExcess,
    generalCommissionInCost(c),
  );
  const generalCommission = Number(c.kgaraCommissionAmount) || 0;
  const customerReceivable = num(c.customerReceivableAmount);
  const insurerReceivable = num(c.insurerReceivableAmount);
  const receipts = x.settlement?.receipts ?? 0;
  const insurerPaid = x.settlement?.insurerReceipts ?? 0;
  const customerPaid = Math.round((receipts - insurerPaid) * 100) / 100;
  const payerOutstanding = (
    due: number | null,
    paid: number,
    ledger: number | undefined,
  ) =>
    due === null
      ? null
      : (ledger ?? resolveCollection(c.status, due, paid).outstanding);
  return {
    ...base,
    margin: marginPercent(base),
    classification: x.category?.code ?? base.classification,
    category: x.category ?? null,
    paidAmount: collection.paid,
    outstandingAmount: collection.outstanding,
    overCollectedAmount: collection.overCollected,
    customerPaidAmount: customerPaid,
    insurerPaidAmount: insurerPaid,
    customerOutstandingAmount: payerOutstanding(
      customerReceivable,
      customerPaid,
      collection.byPayer?.customer,
    ),
    insurerOutstandingAmount: payerOutstanding(
      insurerReceivable,
      insurerPaid,
      collection.byPayer?.insurer,
    ),
    agingDays: debtAgeDays(
      c.status,
      c.completedAt,
      collection.outstanding ?? 0,
      x.now ?? new Date(),
    ),
    generalCommissionAmount: generalCommission,
    unassignedCommissionAmount: unassignedGeneralCommission({
      customerDue: customerReceivable,
      insurerDue: insurerReceivable,
      totalWithTax: base.totalAmountWithTax,
      general: generalCommission,
    }),
    payableAmount: payable.payableAmount,
    commissionPaidAmount: commissionPaid,
    supplierExcessAmount: supplierExcess,
    paidOutAmount: payable.paidOut,
    remainingPayable: payable.remainingPayable,
    overPaidAmount: payable.overPaid,
    dataWarnings: [
      ...(c.dataWarnings ?? []),
      ...resolveReadWarnings(
        x.settlement,
        base.totalAmountWithTax,
        payable.overPaid,
      ),
      ...resolveVoucherWarnings(
        { status: c.status, totalWithTax: base.totalAmountWithTax },
        x.vouchers ?? [],
      ).caseWarnings,
    ],
    vatAmount: num(c.vatAmount),
    customerReceivableAmount: customerReceivable,
    insurerReceivableAmount: insurerReceivable,
    partsAmount: x.lineSplit?.parts ?? null,
    serviceAmount: x.lineSplit?.service ?? null,
    payablePartsAmount: x.payableSplit?.parts ?? null,
    payableOutsourceAmount: x.payableSplit?.outsource ?? null,
    payableCommissionAmount: x.payableSplit?.commission ?? null,
    payableOtherAmount: x.payableSplit?.other ?? null,
    discountAmount: num(c.quoteDetail?.discountAmount),
    preTaxAmount: preTaxOf(base.totalAmountWithTax, num(c.vatAmount)),
    branchName: x.branchName ?? null,
    linkedInvoiceCount: x.links?.total ?? 0,
    linkedInvoiceOutCount: x.links?.outCount ?? 0,
    linkedInvoiceInCount: x.links?.inCount ?? 0,
    linkedInvoiceNumbers: x.links?.invoiceNumbers ?? [],
    ojHasInvoice: ojHasInvoiceOf(base, x.ojInvoicedIds),
    wantsInvoice: c.quoteDetail?.wantsInvoice === true,
  };
}
