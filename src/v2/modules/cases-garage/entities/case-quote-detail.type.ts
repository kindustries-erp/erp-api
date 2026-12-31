/**
 * Đầu phiếu báo giá của vụ việc (cột `cases_garage.quote_detail`), chiếu từ KGara.
 * Chỉ đọc ở v2; xe nhập tay để null. Tiền là number, thiếu dữ liệu là null.
 */
export interface CaseQuoteDetail {
  customerAddress: string | null;
  customerPhone: string | null;
  taxCode: string | null;
  driverName: string | null;
  engineNumber: string | null;
  odometerKm: number | null;
  previousOdometerKm: number | null;
  isInsuranceVehicle: boolean;
  /** Tên bên bảo hiểm, người dùng nhập ở ERP (gợi ý từ khách loại Bảo hiểm). Thiếu là chưa nhập. */
  insurerName?: string | null;
  /** Đã tạo hóa đơn thuế bên KGara hoặc phiếu có tiền thuế. */
  hasVatInvoice: boolean;
  /** Khách muốn xuất hóa đơn, người dùng chọn ở ERP. Thiếu là chưa chọn; không suy từ `hasVatInvoice`. */
  wantsInvoice?: boolean | null;
  /** Phiếu NATIVE xe bảo hiểm: tính thuế cho phần BH trả/khách trả. Thiếu là theo `wantsInvoice`. */
  insuranceSplitWithTax?: boolean | null;
  goodsTotalAmount: number | null;
  preTaxAmount: number | null;
  totalPayableAmount: number | null;
  discountRate: number | null;
  discountAmount: number | null;
  deductibleAmount: number | null;
  penaltyAmount: number | null;
  afterPenaltyAmount: number | null;
  /** Nội bộ thanh toán (KGara `TienFeedback`), xem `rules/internal-payment.rules.ts`. */
  generalCommissionAmount: number | null;
  /** Đã lưu theo cách tính Nội bộ thanh toán; thiếu là phiếu cũ chưa lưu lại. */
  internalPaymentApplied?: boolean;
  insurerCommissionAmount: number | null;
  assessorName: string | null;
  brokerCommissionAmount: number | null;
  brokerName: string | null;
  externalPartsCost: number | null;
  outsourceLaborCost: number | null;
}
