import type { CashflowPurpose } from './cashflow-attributes.constants';

// Nhãn tiếng Việt cho Excel sao kê. Giữ khớp với i18n `bankStatement.cashflow*Options` ở erp-web.
export const CASHFLOW_CLASSIFICATION_EXPORT_LABELS: Record<string, string> = {
  OPERATING: 'Hoạt động kinh doanh',
  INVESTING: 'Đầu tư',
  FINANCING: 'Tài chính',
  OTHER: 'Khác',
};

/** Nhãn mục đích (một nguồn cho Excel sao kê và file đối chiếu). */
export const CASHFLOW_PURPOSE_EXPORT_LABELS: Record<CashflowPurpose, string> = {
  CUSTOMER_PAYMENT: 'Khách hàng thanh toán',
  INSURANCE_CLAIM: 'Bồi thường bảo hiểm',
  SUPPLIER_PAYMENT: 'Thanh toán nhà cung cấp',
  OPEX: 'Chi phí vận hành',
  RENT: 'Thuê mặt bằng / kho',
  SALARY: 'Lương',
  SOCIAL_INSURANCE: 'BHXH',
  INTEREST_EXPENSE: 'Trả lãi vay',
  TAX_CIT: 'Thuế TNDN',
  TAX_VAT: 'Thuế GTGT',
  TAX_OTHER: 'Thuế, phí khác',
  ADVANCE: 'Tạm ứng / Hoàn ứng',
  REFUND: 'Hoàn tiền',
  BANK_FEE: 'Phí ngân hàng',
  OTHER: 'Khác',
  ASSET_PURCHASE: 'Mua sắm tài sản',
  ASSET_DISPOSAL: 'Thanh lý tài sản',
  LENDING: 'Cho vay / Thu hồi cho vay',
  INVESTMENT: 'Đầu tư / Thu hồi đầu tư',
  INTEREST_INCOME: 'Lãi tiền gửi, cổ tức nhận',
  CAPITAL: 'Góp vốn / Hoàn vốn',
  LOAN: 'Vay / Trả nợ gốc vay',
  DIVIDEND_PAID: 'Trả cổ tức, lợi nhuận',
  INTERNAL_TRANSFER: 'Chuyển nội bộ',
};

export const toCashflowExportLabel = (
  labels: Record<string, string>,
  value?: string | null,
): string => (value ? (labels[value] ?? value) : '');
