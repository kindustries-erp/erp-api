/**
 * Dữ liệu báo cáo kỳ Garage V2. Tên trường giữ như báo cáo V1 để sheet và cột không đổi
 * (xem `erp-web/.agents/plans/cases-garage-v2-batch-2/period-report.md`).
 */

/** Phạm vi đọc công nợ: chi nhánh ERP và khoảng `due_base_date` (YYYY-MM-DD). */
export interface PeriodDebtScope {
  branchId?: string;
  from: string;
  to?: string;
}

/** Một dòng công nợ gom theo biển số (sheet Phải thu, Phải trả, Nợ quá hạn). */
export interface PeriodDebtPlateRow {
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
  latestDate: string | null;
  oldestDate: string | null;
}

/** Một phần phải thu (khách hoặc bảo hiểm) của một phiếu trong nhóm đối tượng. */
export interface PeriodDebtCaseRow {
  caseId: string;
  soChungTu: string;
  bienSoXe: string;
  partnerTitle: string;
  partnerCode: string;
  payerType: 'Thu KH' | 'Thu BH';
  invoiceAndVat: string;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  aging0_30: number;
  aging31_60: number;
  aging61_90: number;
  agingOver90: number;
  /** Tỷ trọng trên tổng phải thu của mọi nhóm, 0..1. */
  shareRate: number;
  maxAgingDays: number;
  completedDate: string | null;
  /** Chi phí phải trả của phiếu, chia theo tỷ trọng phần thu. */
  costAmount: number;
  hasVat: boolean;
}

export const PERIOD_DEBT_GROUP_KEYS = [
  'enterprise',
  'individual',
  'insurance',
] as const;
export type PeriodDebtGroupKey = (typeof PERIOD_DEBT_GROUP_KEYS)[number];

export const PERIOD_DEBT_GROUP_TITLES: Record<PeriodDebtGroupKey, string> = {
  enterprise: 'Thu Khách hàng Doanh nghiệp',
  individual: 'Thu Khách hàng Cá nhân',
  insurance: 'Thu Bảo hiểm',
};

/** Một nhóm đối tượng phải thu (một sheet). */
export interface PeriodDebtGroupSection {
  key: PeriodDebtGroupKey;
  title: string;
  /** Số đối tác khác nhau trong nhóm. */
  partnerCount: number;
  caseCount: number;
  vehicleCount: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  costAmount: number;
  /** Phải thu của đối tác có hóa đơn; còn lại là chưa có hóa đơn. */
  withInvoiceAmount: number;
  noInvoiceAmount: number;
  cases: PeriodDebtCaseRow[];
}

/** Đủ dữ liệu công nợ cho báo cáo kỳ. */
export interface PeriodDebtData {
  customerRows: PeriodDebtPlateRow[];
  supplierRows: PeriodDebtPlateRow[];
  customerSections: PeriodDebtGroupSection[];
}

/** Một tháng (năm, tháng 1..12). */
export interface PeriodMonthRef {
  year: number;
  month: number;
}

/** Một khoản của lãi lỗ (chi phí vận hành, tài chính, hoa hồng, điều chỉnh giá vốn). */
export interface PeriodPnlLineItem {
  categoryKey: string;
  categoryName: string;
  amount: number;
  /** Ghi chú của dòng nhập; thiếu thì không có. */
  note?: string;
}

/** Doanh thu và giá vốn từ phiếu của một nhóm phân loại trong tháng. */
export interface PeriodPnlSegment {
  key: 'KY_GUI' | 'SUA_CHUA_CHUNG' | 'OJ' | 'KHAC';
  label: string;
  caseCount: number;
  revenue: number;
  cogs: number;
}

/** Lãi lỗ một tháng, cùng trường với `PnlMonthRow` của V1. */
export interface PeriodPnlMonthRow extends PeriodMonthRef {
  revenue: number;
  /** Giá vốn từ phiếu cộng điều chỉnh giá vốn nhập tay. */
  cogs: number;
  /** Giá vốn từ phiếu. */
  cogsDirect: number;
  cogsAdjustmentItems: PeriodPnlLineItem[];
  /** Tổng bằng `revenue`. */
  revenueSegments: PeriodPnlSegment[];
  grossProfit: number;
  /** Lợi nhuận gộp trên doanh thu, 0..100. */
  grossMarginRate: number;
  opexTotal: number;
  opexItems: PeriodPnlLineItem[];
  financialTotal: number;
  financialItems: PeriodPnlLineItem[];
  /** Lợi nhuận gộp trừ chi phí vận hành. */
  netBeforeCommission: number;
  /** Chi phí bán hàng HHBH. */
  hhbhTotal: number;
  commissionTotal: number;
  commissionItems: PeriodPnlLineItem[];
  netAfterCommission: number;
}

/** Tổng phiếu hoàn thành trong một tháng (từ `cases_garage`). */
export interface PeriodPnlCaseTotals {
  caseCount: number;
  revenue: number;
  cogs: number;
  /** Theo phân loại; phần còn lại là "Khác". */
  kyGui: { caseCount: number; revenue: number; cogs: number };
  suaChuaChung: { caseCount: number; revenue: number; cogs: number };
  oj: { caseCount: number; revenue: number; cogs: number };
}

/** Một nhóm chi phí nhập tay của tháng. */
export interface PeriodOpexGroup {
  total: number;
  items: PeriodPnlLineItem[];
}

/** Chi phí nhập tay của tháng, đã phân nhóm như V1 (`GarageOpexService.getSummaryByPeriod`). */
export interface PeriodOpexSummary {
  directCost: PeriodOpexGroup;
  /** Chi phí bán hàng (HHBH). */
  selling: PeriodOpexGroup;
  opex: PeriodOpexGroup;
  financial: PeriodOpexGroup;
  /** Hoa hồng nhập tay (`HOA_HONG_*` trừ SALE và DV). */
  commission: PeriodOpexGroup;
}

/** Nhóm dòng tiền: Thu, Dự thu, Chi, Dự chi (cùng định nghĩa V1). */
export type PeriodCashflowCategory =
  | 'ACTUAL_IN'
  | 'EXPECTED_IN'
  | 'ACTUAL_OUT'
  | 'PLANNED_OUT';

/** Một phiếu thu chi xưởng trong kỳ, cùng trường với `LedgerVoucherRow` của V1. */
export interface PeriodVoucherRow {
  voucherCode: string;
  transDate: string;
  type: 'RECEIPT' | 'PAYMENT';
  paymentStatus: string | null;
  paymentContent: string;
  partnerName: string;
  licensePlate: string;
  soChungTu: string;
  paymentMethod: string;
  note: string;
  amount: number;
  category: PeriodCashflowCategory;
}

/** Tổng theo nhóm dòng tiền; `net` = thu − chi thực tế. */
export interface PeriodCashflowTotals {
  actualIn: number;
  expectedIn: number;
  actualOut: number;
  plannedOut: number;
  net: number;
}

export interface PeriodCashflow {
  vouchers: PeriodVoucherRow[];
  totals: PeriodCashflowTotals;
}

/** Số liệu kỳ liền trước (cùng độ dài) cho dòng so sánh trên Tổng quan. */
export interface PeriodPrevious {
  range: { from: string; to: string };
  vouchers: PeriodVoucherRow[];
  customerRows: PeriodDebtPlateRow[];
  supplierRows: PeriodDebtPlateRow[];
}

/** Mục của file báo cáo kỳ (chọn nhiều), cùng khóa với V1. */
export const PERIOD_REPORT_SECTION_KEYS = [
  'overview',
  'pnl',
  'receivables',
  'payables',
  'overdue',
  'cashflow',
] as const;
export type PeriodReportSectionKey =
  (typeof PERIOD_REPORT_SECTION_KEYS)[number];
