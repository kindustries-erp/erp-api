import type {
  CashflowClassification,
  CashflowPurpose,
} from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';
import { CASHFLOW_PURPOSE_EXPORT_LABELS } from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-labels';

/** Nhãn tiếng Việt trong dropdown; khớp nhãn ở web (`cashflowAttributeLabels`). */
export const RECON_CLASSIFICATION_LABELS: Record<
  CashflowClassification,
  string
> = {
  OPERATING: 'Hoạt động kinh doanh',
  INVESTING: 'Đầu tư',
  FINANCING: 'Tài chính',
  OTHER: 'Khác',
};

export const RECON_PURPOSE_LABELS: Record<CashflowPurpose, string> =
  CASHFLOW_PURPOSE_EXPORT_LABELS;
