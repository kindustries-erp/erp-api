export type DebtInvoiceStatus =
  | 'FULL'
  | 'PARTIAL'
  | 'NONE'
  /** Phiếu không xuất hóa đơn cho khách. */
  | 'NOT_ISSUED'
  /** Hóa đơn hết hiệu lực, khoản nợ giảm tiền hoặc hết hiệu lực sau khi cấn. */
  | 'REVIEW'
  /** Vật tư xuất kho: hóa đơn theo dõi ở đơn mua. */
  | 'STOCK'
  /** Hoa hồng: không cấn hóa đơn. */
  | 'COMMISSION';

export type DebtInvoiceReviewReason =
  | 'INVOICE_INACTIVE'
  | 'OVER_ALLOCATED'
  | 'DEBT_INACTIVE';

export interface DebtInvoiceAllocationDto {
  id: string;
  invoiceId: string;
  code: string;
  issueDate: string | null;
  partnerName: string | null;
  totalAmount: number;
  amount: number;
  /** Lý do hóa đơn không còn dùng được, `null` là còn hiệu lực. */
  blockedReason: string | null;
}

/** Tiền của khoản này về bằng dòng sao kê đang cấn vào hóa đơn của khoản khác. */
export interface DebtInvoiceCrossStatementDto {
  statementCode: string;
  invoiceId: string;
  invoiceCode: string;
  otherDebtId: string;
}

export interface DebtInvoiceLineDto {
  debtId: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyType: string;
  partyName: string | null;
  originalAmount: number;
  settledAmount: number;
  invoicedAmount: number;
  /** Số còn thiếu hóa đơn, không âm. */
  missingAmount: number;
  status: DebtInvoiceStatus;
  reviewReasons: DebtInvoiceReviewReason[];
  canAllocate: boolean;
  allocations: DebtInvoiceAllocationDto[];
  crossStatements: DebtInvoiceCrossStatementDto[];
}

export interface DebtInvoiceSuggestionDto {
  debtId: string;
  invoiceId: string;
  code: string;
  issueDate: string | null;
  partnerName: string | null;
  amount: number;
}

export interface CaseDebtInvoicesDto {
  caseId: string;
  lines: DebtInvoiceLineDto[];
  suggestions: DebtInvoiceSuggestionDto[];
  /** Phiếu xe ngoài chưa vào công nợ: phải gắn hóa đơn đầu ra vào phiếu trước. */
  needsOutInvoice: boolean;
}

export interface DebtInvoiceCandidateDto {
  invoiceId: string;
  code: string;
  issueDate: string | null;
  partnerName: string | null;
  taxCode: string | null;
  totalAmount: number;
  /** Số còn cấn được vào các khoản nợ garage. */
  remaining: number;
  linkedToCase: boolean;
}

export interface DebtInvoiceCandidatesDto {
  items: DebtInvoiceCandidateDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}
