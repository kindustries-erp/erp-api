import type { PaginationMeta } from '@/common/utils/paginated-result';
import type {
  CaseLinkedInvoiceDetail,
  CaseSettlementDetail,
} from '../legacy-source/legacy-case.reader';
import type { LedgerCommissionSplit } from '../rules/case-commission.rules';
import type { CaseCostBreakdown } from '../rules/case-money.rules';
import type { CasePayerSplit } from '../rules/case-settlement.rules';
import type { CaseStatus } from '../entities/case-garage.enums';

/** Tóm tắt tài chính của một vụ việc. Số tổng trùng với danh sách và chi tiết; không đọc số KGara tự tính. */
export interface CaseFinancialSummary {
  caseId: string;
  caseCode: string;
  status: CaseStatus;
  receivable: CasePayerSplit & {
    total: number;
    paid: number;
    /** Null khi phiếu chưa hoàn thành. */
    outstanding: number | null;
    overCollected: number;
    /** HH chung chưa biết khách hay bảo hiểm chịu; không tính vào phần thu của bên nào. */
    unassignedCommission: number;
  };
  /**
   * `cost`, `amount`, `remaining`, `overPaid` là null khi chưa ghi nhận chi phí (phiếu chưa hoàn
   * thành). `amount` là số phải trả: chi phí trừ HH chung.
   */
  payable: {
    cost: number | null;
    amount: number | null;
    paidOut: number;
    /** Phần của `paidOut` không có dòng cấn trừ: hoa hồng theo đơn. */
    commissionPaid: number;
    /** Chi vượt phần NCC: không nằm trong `paidOut`, vẫn là tiền đã chi thật. */
    supplierExcess: number;
    remaining: number | null;
    overPaid: number | null;
  };
  result: {
    revenue: number | null;
    cost: number | null;
    profit: number | null;
    margin: number | null;
  };
  /** Tiền thực thu trừ tiền thực chi, tính cả phiếu chưa hoàn thành. */
  cashBalance: number;
  dataWarnings: string[];
}

export interface CaseSettlementListResponse {
  items: CaseSettlementDetail[];
  pagination: PaginationMeta;
}

export interface CaseLinkedInvoiceListResponse {
  items: CaseLinkedInvoiceDetail[];
  pagination: PaginationMeta;
}

/** Lãi gộp của một vụ việc. Doanh thu, chi phí, lãi trùng với danh sách; chưa hoàn thành thì để trống. */
export interface CaseGrossProfit {
  caseId: string;
  caseCode: string;
  status: CaseStatus;
  revenue: number | null;
  cost: number | null;
  profit: number | null;
  margin: number | null;
  /** Chiết khấu (TK 521) đã trừ khỏi doanh thu; null khi chưa ghi nhận hoặc không có bút toán. */
  discount: number | null;
  costBreakdown: CaseCostBreakdown | null;
  /**
   * Tách của `costBreakdown.commission` (TK 1543) thành HH giám định viên và môi giới; null khi chưa
   * có cơ cấu chi phí hoặc sổ lệch số trên phiếu.
   */
  commissionSplit: LedgerCommissionSplit | null;
  dataWarnings: string[];
}
