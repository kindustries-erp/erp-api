import type { PaginationMeta } from '@/common/utils/paginated-result';
import type { GarageManagementLine } from '@/v2/modules/cashflow-garage/dto/garage-management-line.types';
import type {
  DebtInvoiceAllocationDto,
  DebtInvoiceCrossStatementDto,
  DebtInvoiceReviewReason,
  DebtInvoiceStatus,
  DebtInvoiceSuggestionDto,
} from '@/v2/modules/debt-invoices-garage/dto/debt-invoices-response.types';
import type { DebtInvoiceKind } from '@/v2/modules/debt-invoices-garage/rules/debt-invoices.rules';

import type {
  SettlementAction,
  SettlementTodo,
} from '../rules/settlement-line.rules';

export interface SettlementVoucherDto {
  id: string;
  code: string;
  date: string | null;
  /** Phần trả cho khoản này. */
  amount: number;
  /** Cả phiếu, có thể trả nhiều khoản. */
  voucherAmount: number;
  isCash: boolean;
  /** Số khoản khác phiếu này đang trả. */
  otherDebts: number;
  /** `null` khi chưa gắn, hoặc người xem không có quyền nguồn sao kê (`statementHidden`). */
  statement: { id: string; code: string; date: string | null } | null;
  statementHidden: boolean;
  needsStatement: boolean;
}

export interface SettlementLineDto {
  debtId: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  kind: DebtInvoiceKind;
  partyType: string;
  partyName: string | null;
  originalAmount: number;
  settledAmount: number;
  /** Số còn nợ, không âm. */
  outstanding: number;
  vouchers: SettlementVoucherDto[];
  invoiceStatus: DebtInvoiceStatus;
  invoicedAmount: number;
  missingInvoice: number;
  reviewReasons: DebtInvoiceReviewReason[];
  invoices: DebtInvoiceAllocationDto[];
  /** Hóa đơn đã gắn vào phiếu, khớp khoản này nhưng chưa cấn. */
  waitingInvoices: DebtInvoiceSuggestionDto[];
  crossStatements: DebtInvoiceCrossStatementDto[];
  todo: SettlementTodo[];
  action: SettlementAction | null;
}

/** Bước nào người xem làm được; API vẫn kiểm lại khi ghi. */
export interface SettlementPermissionsDto {
  /** Lập phiếu thu chi mới. */
  pay: boolean;
  /** Gắn, gỡ sao kê của phiếu đã có. */
  statement: boolean;
  cancel: boolean;
  invoice: boolean;
  /** Cấn sao kê với hóa đơn. */
  net: boolean;
}

export interface CaseSettlementDto {
  caseId: string;
  lines: SettlementLineDto[];
  /** Phiếu xe ngoài chưa vào công nợ: phải gắn hóa đơn đầu ra vào phiếu trước. */
  needsOutInvoice: boolean;
  permissions: SettlementPermissionsDto;
}

export interface SettlementStatementDto extends GarageManagementLine {
  isMatch: boolean;
  selectable: boolean;
  /** Lý do không dùng được dòng này; `null` là dùng được. */
  blockedReason: string | null;
}

export interface SettlementStatementsDto {
  items: SettlementStatementDto[];
  pagination: PaginationMeta;
}

/** Một việc lệnh đã làm (hoặc sẽ làm khi chạy thử), theo thứ tự. Web dựng câu hiển thị từ đây. */
export type SettlementEffect =
  | {
      type: 'VOUCHER_CREATED';
      /** Trống khi chạy thử: số phiếu chỉ có khi lưu. */
      voucherCode: string | null;
      statementCode: string | null;
      amount: number;
    }
  | { type: 'STATEMENT_LINKED'; voucherCode: string; statementCode: string }
  | {
      type: 'INVOICE_ALLOCATED' | 'INVOICE_RELEASED';
      invoiceCode: string;
      amount: number;
    }
  | {
      type: 'STATEMENT_NETTED' | 'STATEMENT_UNNETTED';
      statementCode: string;
      invoiceCode: string;
      amount: number;
    }
  | {
      type: 'VOUCHER_CANCELLED';
      voucherCode: string;
      amount: number;
      otherDebts: number;
    }
  | {
      type: 'STATEMENT_UNLINKED';
      voucherCode: string;
      statementCode: string;
      otherDebts: number;
    };

export interface SettlementResultData {
  debtId: string;
  caseId: string;
  voucherId: string | null;
  effects: SettlementEffect[];
  outstandingBefore: number;
  outstandingAfter: number;
}
