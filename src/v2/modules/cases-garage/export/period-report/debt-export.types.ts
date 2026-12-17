/** Dòng công nợ đưa vào các sheet của báo cáo kỳ. */

/** Dòng chuẩn hóa dùng chung cho công nợ khách hàng và nhà cung cấp. */
export interface GarageDebtExportRow {
  licensePlate: string;
  partnerCode: string;
  partnerName: string;
  caseCount: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  aging0_30: number;
  aging31_60: number;
  aging61_90: number;
  agingOver90: number;
  maxAgingDays: number;
  latestDate?: string | Date | null;
  oldestDate?: string | Date | null;
}

/** Dòng dữ liệu chi tiết cho từng phiếu dịch vụ (Case). */
export interface GarageDebtCaseExportRow {
  stt?: number;
  caseId: string;
  soChungTu: string;
  bienSoXe: string;
  partnerTitle: string;
  partnerCode?: string;
  payerType: string;
  invoiceAndVat: string;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  aging0_30: number;
  aging31_60: number;
  aging61_90: number;
  agingOver90: number;
  shareRate: number;
  maxAgingDays: number;
  completedDate?: string;
  /** Chi phí hồ sơ (đã chia theo tỷ trọng nếu có cả phần BH và KH); dùng cho "Phải chi" theo nhóm. */
  costAmount?: number;
  /** Hồ sơ có tiền thuế VAT (phần thu BH hoặc KH của hồ sơ). */
  hasVat?: boolean;
}

/** Nhóm đối tượng gom các phiếu dịch vụ (VD: KH Doanh nghiệp, KH Cá nhân, Bảo hiểm). */
export interface GarageDebtGroupExportSection {
  key: string;
  title: string;
  partnerCount: number;
  caseCount: number;
  vehicleCount: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  /** Tổng chi phí hồ sơ của nhóm; không có thì 0. */
  costAmount?: number;
  cases: GarageDebtCaseExportRow[];
}
