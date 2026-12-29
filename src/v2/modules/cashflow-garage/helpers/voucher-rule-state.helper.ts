import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import type { GarageVoucherRuleState } from '../rules/cashflow-voucher.rules';

/** Phiếu v2 theo hình dạng của luật nhập phiếu dùng chung với v1 (v1 gọi trạng thái là `paymentStatus`). */
export const toRuleState = (v: {
  voucherType?: string;
  status?: string | null;
  amount?: number | string;
  paymentMethod?: string | null;
  paymentContent?: string | null;
  caseId?: string | null;
  note?: string | null;
}): GarageVoucherRuleState => ({
  voucherType: v.voucherType,
  paymentStatus: v.status,
  amount: v.amount,
  paymentMethod: v.paymentMethod,
  paymentContent: v.paymentContent,
  caseId: v.caseId,
  note: v.note,
});

/** Đối tượng + tài khoản nhận của phiếu, để biết lần sửa có đổi đối tượng không. */
export const partnerSignature = (v: CashflowVoucherGarage): string =>
  `${v.partnerName ?? ''}|${v.qrAccountNumber ?? ''}|${v.qrBankBin ?? ''}`;
