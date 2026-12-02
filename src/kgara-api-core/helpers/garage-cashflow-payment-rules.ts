export type GarageVoucherType = 'RECEIPT' | 'PAYMENT';
export type GaragePaymentStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'PAID'
  | 'EXPECTED'
  | 'CANCELLED';

export interface GaragePaymentRuleInput {
  voucherType?: GarageVoucherType | string | null;
  paymentStatus?: GaragePaymentStatus | string | null;
  paymentContent?: string | null;
}

export const PAYMENT_CONTENT_HHBH = '4. HHBH';
export const PAYMENT_CONTENT_SALE_COMMISSION = '5. HH Bán hàng';
export const PAYMENT_CONTENT_DV_COMMISSION = '6. HH Xưởng';
export const PAYMENT_CONTENT_DV_COMMISSION_LEGACY = '6. HH Thưởng';
/** Hoa hồng KGara theo từng phiếu dịch vụ. Số 6.x chỉ để xếp gần nhau, không thuộc HH Xưởng. */
export const PAYMENT_CONTENT_BROKER_COMMISSION = '6.1. HH môi giới';
export const PAYMENT_CONTENT_ASSESSOR_COMMISSION = '6.2. HH giám định viên';
export const PAYMENT_CONTENT_GENERAL_COMMISSION = '6.3. HH chung';
export const PAYMENT_CONTENT_CONSUMABLES = '10. Vật tư tiêu hao';
export const PAYMENT_CONTENT_CONSUMABLES_LEGACY = '8. Vật tư tiêu hao';
/** Chi cho một phiếu dịch vụ nhưng không nằm trong chi phí phiếu: không trừ công nợ, vào Giá vốn. */
export const PAYMENT_CONTENT_OUTSIDE_CASE = '12. Chi ngoài phiếu dịch vụ';

export const COMMISSION_PAYMENT_CONTENTS = [
  PAYMENT_CONTENT_HHBH,
  PAYMENT_CONTENT_SALE_COMMISSION,
  PAYMENT_CONTENT_DV_COMMISSION,
  PAYMENT_CONTENT_DV_COMMISSION_LEGACY,
  '5. HHNV',
  PAYMENT_CONTENT_BROKER_COMMISSION,
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_GENERAL_COMMISSION,
];

/** Hoa hồng theo đơn: bắt buộc gắn phiếu dịch vụ, ghi chú không thay được. */
export const CASE_COMMISSION_PAYMENT_CONTENTS: readonly string[] = [
  PAYMENT_CONTENT_BROKER_COMMISSION,
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_GENERAL_COMMISSION,
];

/** Nội dung chi bắt buộc gắn phiếu dịch vụ, ghi chú không thay được. */
export const CASE_LINKED_PAYMENT_CONTENTS: readonly string[] = [
  ...CASE_COMMISSION_PAYMENT_CONTENTS,
  PAYMENT_CONTENT_OUTSIDE_CASE,
];

export function isCommissionPaymentContent(content?: string | null): boolean {
  if (!content) return false;
  return (
    COMMISSION_PAYMENT_CONTENTS.includes(content) ||
    content.startsWith('4. HHBH') ||
    content.startsWith('5. HH Bán hàng') ||
    content.startsWith('6. HH Xưởng') ||
    content.startsWith('6. HH Thưởng') ||
    content.includes('HH Bán hàng') ||
    content.includes('HH Xưởng') ||
    content.includes('HH Thưởng')
  );
}

/** Nội dung chi ghi vào garage-opex (nhóm Giá vốn) thay vì trừ công nợ garage. */
export const OPEX_ROUTED_PAYMENT_CONTENTS: Record<
  string,
  { categoryKey: string; categoryName: string }
> = {
  [PAYMENT_CONTENT_HHBH]: {
    categoryKey: 'HHBH',
    categoryName: 'HHBH',
  },
  [PAYMENT_CONTENT_CONSUMABLES]: {
    categoryKey: 'VAT_TU_TIEU_HAO',
    categoryName: 'Vật tư tiêu hao',
  },
  [PAYMENT_CONTENT_CONSUMABLES_LEGACY]: {
    categoryKey: 'VAT_TU_TIEU_HAO',
    categoryName: 'Vật tư tiêu hao',
  },
  [PAYMENT_CONTENT_OUTSIDE_CASE]: {
    categoryKey: 'CHI_NGOAI_PHIEU_DV',
    categoryName: 'Chi ngoài phiếu dịch vụ',
  },
};

const isOpexRoutedContent = (content?: string | null): boolean =>
  !!content &&
  Object.prototype.hasOwnProperty.call(OPEX_ROUTED_PAYMENT_CONTENTS, content);

/** Phiếu chi chỉ trừ công nợ garage khi Đã chi và nội dung không thuộc nhóm chi phí trực tiếp hoặc hoa hồng. */
export function isDebtOffsetPayment(v: GaragePaymentRuleInput): boolean {
  return (
    v.voucherType === 'PAYMENT' &&
    v.paymentStatus === 'PAID' &&
    !isOpexRoutedContent(v.paymentContent) &&
    !isCommissionPaymentContent(v.paymentContent)
  );
}

/** Phiếu thu trừ công nợ garage khi không phải Dự thu (EXPECTED) và không bị hủy (CANCELLED). */
export function isReceiptSettled(v: GaragePaymentRuleInput): boolean {
  return (
    v.voucherType === 'RECEIPT' &&
    v.paymentStatus !== 'EXPECTED' &&
    v.paymentStatus !== 'CANCELLED'
  );
}

/** Phiếu thu có settlement khi không phải Dự thu; phiếu chi chỉ khi Đã chi và không thuộc nhóm ghi chi phí trực tiếp hoặc hoa hồng. */
export function shouldHaveSettlement(v: GaragePaymentRuleInput): boolean {
  if (v.voucherType === 'RECEIPT') {
    return isReceiptSettled(v);
  }
  return isDebtOffsetPayment(v);
}

/** Phiếu chi nhóm chi phí trực tiếp (`OPEX_ROUTED_PAYMENT_CONTENTS`) đã duyệt hoặc đã chi được ghi vào garage-opex. */
export function isRecordedToOpex(v: GaragePaymentRuleInput): boolean {
  return (
    v.voucherType === 'PAYMENT' &&
    (v.paymentStatus === 'APPROVED' || v.paymentStatus === 'PAID') &&
    isOpexRoutedContent(v.paymentContent)
  );
}

/** Phiếu chi đã Đã chi thì khóa trạng thái thanh toán và loại phiếu. */
export function isPaymentLocked(v: GaragePaymentRuleInput): boolean {
  return v.voucherType === 'PAYMENT' && v.paymentStatus === 'PAID';
}

export function getOpexCategoryForContent(content?: string | null) {
  return isOpexRoutedContent(content)
    ? OPEX_ROUTED_PAYMENT_CONTENTS[content as string]
    : null;
}
