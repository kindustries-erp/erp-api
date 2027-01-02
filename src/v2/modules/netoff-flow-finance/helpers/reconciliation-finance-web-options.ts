import {
  CASHFLOW_PURPOSE_CATALOG,
  CASHFLOW_PURPOSES,
  type CashflowPurpose,
  isPurposeAllowedForDirection,
} from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';

import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';
import type { FinanceWebPurpose } from './reconciliation-finance-web.types';

/** Mục đích không có hóa đơn: không báo thiếu, không gợi ý. Chỉ khai ở đây, web nhận qua `purposes`. */
const NO_INVOICE: ReadonlySet<CashflowPurpose> = new Set<CashflowPurpose>([
  'SALARY',
  'SOCIAL_INSURANCE',
  'INTEREST_EXPENSE',
  'INTEREST_INCOME',
  'TAX_CIT',
  'TAX_VAT',
  'TAX_OTHER',
  'BANK_FEE',
  'CAPITAL',
  'LOAN',
  'DIVIDEND_PAID',
  'INTERNAL_TRANSFER',
]);

export const needsNoInvoice = (purpose: string | null): boolean =>
  NO_INVOICE.has(purpose as CashflowPurpose);

export const financeWebPurposes = (): FinanceWebPurpose[] =>
  CASHFLOW_PURPOSES.map((id) => ({
    id,
    label: RECON_PURPOSE_LABELS[id],
    directions: (['IN', 'OUT'] as const).filter((d) =>
      isPurposeAllowedForDirection(id, d),
    ),
    classification:
      RECON_CLASSIFICATION_LABELS[CASHFLOW_PURPOSE_CATALOG[id].classification],
    noInvoice: needsNoInvoice(id),
  }));
