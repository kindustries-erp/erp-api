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
  /** Đã tạo hóa đơn thuế bên KGara hoặc phiếu có tiền thuế. */
  hasVatInvoice: boolean;
  goodsTotalAmount: number | null;
  preTaxAmount: number | null;
  totalPayableAmount: number | null;
  discountRate: number | null;
  discountAmount: number | null;
  deductibleAmount: number | null;
  penaltyAmount: number | null;
  afterPenaltyAmount: number | null;
  generalCommissionAmount: number | null;
  insurerCommissionAmount: number | null;
  assessorName: string | null;
  brokerCommissionAmount: number | null;
  brokerName: string | null;
  externalPartsCost: number | null;
  outsourceLaborCost: number | null;
}
