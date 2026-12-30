import type { DebtGroupBy } from '../helpers/debt-group.sql';

/** Kiểu response analytics công nợ garage. Hình dạng giữ như V1 để web chuyển route không đổi contract. */

export interface GarageAgingTotals {
  d0_30: number;
  d31_60: number;
  d61_90: number;
  over90: number;
}

export interface GarageTimeHorizonItem {
  receivable: number;
  payable: number;
  net: number;
}

export interface GarageAgingComparisonItem {
  bracket: '0_30' | '31_60' | '61_90' | 'over_90';
  label: string;
  receivableAmount: number;
  payableAmount: number;
  netAmount: number;
}

export interface GarageForecastHorizons {
  next7Days: GarageTimeHorizonItem;
  next30Days: GarageTimeHorizonItem;
  expectedCashflow: GarageTimeHorizonItem;
  defaultRiskProvision: {
    receivableRisk: number;
    payableRisk: number;
    netRisk: number;
  };
}

export interface GarageTopDebtPartner {
  /** Cách gộp của dòng (V2, đọc sổ nợ); mở chi tiết bằng `groupBy` + `groupKey`. */
  groupBy?: DebtGroupBy;
  groupKey?: string;
  /** Biển số của nhóm (V2). */
  licensePlates?: string[];
  /** Tài khoản KGara; cùng mã ở hai tài khoản là hai đối tác khác nhau. */
  accountKey: string;
  partnerCode: string;
  partnerName: string;
  totalAmount: number;
  balanceAmount: number;
  overdueAmount: number;
  maxAgingDays: number;
  caseCount: number;
}

/** Số tiền của một chiều trong một tháng phát sinh nợ. */
export interface GarageDebtMonthAmounts {
  total: number;
  paid: number;
  remaining: number;
  caseCount: number;
}

/** Phải thu một tháng; `remainingBy` cộng lại bằng `remaining`. */
export interface GarageReceivableMonth extends GarageDebtMonthAmounts {
  remainingBy: { customer: number; insurer: number };
}

/** Phải trả một tháng; `parts` + `outsource` + `commission` bằng `remaining`. */
export interface GaragePayableMonth extends GarageDebtMonthAmounts {
  remainingBy: {
    /** Phụ tùng, đã gồm `unclassified` */
    parts: number;
    /** Gia công ngoài */
    outsource: number;
    /** Hoa hồng bảo hiểm, môi giới */
    commission: number;
    /** Phần trong `parts` chưa rõ là phụ tùng hay gia công ngoài */
    unclassified: number;
  };
}

/** Công nợ một tháng, theo tháng của ngày tính nợ. */
export interface GarageDebtMonth {
  /** `YYYY-MM` */
  month: string;
  receivable: GarageReceivableMonth;
  payable: GaragePayableMonth;
}

export interface GarageDebtsAnalyticsResponse {
  summary: {
    totalReceivable: number;
    paidReceivable: number;
    remainingReceivable: number;
    totalPayable: number;
    paidPayable: number;
    remainingPayable: number;
    netBalance: number;
    collectionRate: number;
    paymentRate: number;
    /** Thu dư: phần đã thu vượt số phải thu, cộng theo từng dòng nợ. */
    overCollected: number;
    overCollectedCount: number;
    /** Chi dư: phần đã trả vượt số phải trả, không gồm `supplierExcess`. */
    overPaid: number;
    overPaidCount: number;
    /** Chi vượt phần NCC ở phiếu có dòng hoa hồng; không nằm trong `paidPayable`. */
    supplierExcess: number;
    supplierExcessCount: number;
  };
  agingComparison: GarageAgingComparisonItem[];
  timeHorizons: {
    nextWeekDue: GarageTimeHorizonItem;
    nextMonthDue: GarageTimeHorizonItem;
    overdue31To60: GarageTimeHorizonItem;
    overdue61To90: GarageTimeHorizonItem;
    /** @deprecated Tương thích client cũ: bằng overdue31To60 + overdue61To90. */
    overdue30To90: GarageTimeHorizonItem;
    criticalOverdue90Plus: GarageTimeHorizonItem;
  };
  forecastHorizons: GarageForecastHorizons;
  cashTrend: Array<{
    label: string;
    cashIn: number;
    cashOut: number;
    netCash: number;
  }>;
  /** Phải thu, phải trả từng tháng, cũ trước mới sau; cộng lại bằng `summary`. */
  months: GarageDebtMonth[];
  topReceivableCustomers: GarageTopDebtPartner[];
  topPayableSuppliers: GarageTopDebtPartner[];
}
