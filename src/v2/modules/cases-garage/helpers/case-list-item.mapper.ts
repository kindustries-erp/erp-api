import { ojHasInvoiceOf } from '../legacy-source/legacy-oj.rules';
import type { CaseListItem } from '../dto/case-list.types';
import type { CaseGarage } from '../entities/case-garage.entity';
import {
  debtAgeDays,
  marginPercent,
  resolveCollection,
  resolvePayable,
} from '../rules/case-money.rules';
import {
  CaseSettlementSums,
  resolveReadWarnings,
} from '../rules/case-settlement.rules';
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
  /** Id phiếu OJ đã gắn hóa đơn đầu ra còn hiệu lực. */
  ojInvoicedIds?: ReadonlySet<string>;
  /** Thời điểm tính tuổi nợ; mặc định là lúc gọi. */
  now?: Date;
}

const num = (v: number | string | null | undefined): number | null =>
  v == null || v === '' ? null : Number(v);

/** Header v2 + số liệu dẫn xuất (cấn trừ, hóa đơn liên kết, biên lợi nhuận, cảnh báo) → dòng danh sách. */
export function toCaseListItem(
  c: CaseGarage,
  x: CaseListExtras = {},
): CaseListItem {
  const { services: _services, ...base } = toCaseResponse(c);
  const collection = resolveCollection(
    c.status,
    base.totalAmountWithTax,
    x.settlement?.receipts ?? 0,
  );
  const payable = resolvePayable(base.cost, x.settlement?.payments ?? 0);
  return {
    ...base,
    margin: marginPercent(base),
    classification: x.category?.code ?? base.classification,
    category: x.category ?? null,
    paidAmount: collection.paid,
    outstandingAmount: collection.outstanding,
    overCollectedAmount: collection.overCollected,
    agingDays: debtAgeDays(
      c.status,
      c.completedAt,
      collection.outstanding ?? 0,
      x.now ?? new Date(),
    ),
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
    ],
    vatAmount: num(c.vatAmount),
    customerReceivableAmount: num(c.customerReceivableAmount),
    insurerReceivableAmount: num(c.insurerReceivableAmount),
    branchName: x.branchName ?? null,
    linkedInvoiceCount: x.links?.total ?? 0,
    linkedInvoiceOutCount: x.links?.outCount ?? 0,
    linkedInvoiceInCount: x.links?.inCount ?? 0,
    ojHasInvoice: ojHasInvoiceOf(base, x.ojInvoicedIds),
  };
}
