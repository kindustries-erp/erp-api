import type {
  CashflowClassification,
  CashflowPurpose,
} from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';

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

export const RECON_PURPOSE_LABELS: Record<CashflowPurpose, string> = {
  CUSTOMER_PAYMENT: 'Khách hàng thanh toán',
  SUPPLIER_PAYMENT: 'Thanh toán nhà cung cấp',
  SALARY: 'Lương',
  TAX: 'Thuế',
  SOCIAL_INSURANCE: 'BHXH',
  BANK_FEE: 'Phí ngân hàng',
  RENT: 'Thuê mặt bằng / kho',
  INSURANCE_CLAIM: 'Bồi thường bảo hiểm',
  ADVANCE: 'Tạm ứng / Hoàn ứng',
  REFUND: 'Hoàn tiền khách',
  LOAN: 'Vay / Trả nợ',
  OPEX: 'Chi phí vận hành',
  ASSET_PURCHASE: 'Mua sắm tài sản',
  ASSET_DISPOSAL: 'Thanh lý tài sản',
  INVESTMENT: 'Đầu tư / Thu hồi đầu tư',
  INTEREST_INCOME: 'Lãi tiền gửi',
  CAPITAL: 'Góp vốn / Chia lợi nhuận',
  INTERNAL_TRANSFER: 'Chuyển nội bộ',
  OTHER: 'Khác',
};
