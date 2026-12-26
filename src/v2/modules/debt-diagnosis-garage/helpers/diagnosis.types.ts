export type DiagnosisParty = 'CUSTOMER' | 'INSURER';

export type InvoiceCheckStatus = 'OK' | 'MISMATCH' | 'MISSING' | 'NOT_REQUIRED';

/**
 * Bằng chứng tiền về của một phiếu thu đã ghi "đã thu". LINKED: đã gắn dòng sao kê. MATCHED: chưa gắn,
 * có dòng khớp để gắn. NONE: chưa gắn, không thấy dòng khớp. NOT_BANK: phương thức không qua sao kê.
 * NOT_REQUIRED: phiếu không xuất hóa đơn nên không đối chiếu sao kê.
 */
export type ReceiptEvidence =
  | 'LINKED'
  | 'MATCHED'
  | 'NOT_BANK'
  | 'NONE'
  | 'NOT_REQUIRED';

export type BankLineSignal =
  | 'PLATE'
  | 'CASE_CODE'
  | 'INVOICE_NO'
  | 'NAME'
  | 'AMOUNT'
  | 'OTHER_PLATE';

/** STRONG: có biển số, mã phiếu hoặc số hóa đơn. LIKELY: đúng tên. POSSIBLE: cần người dùng tự xem. */
export type BankLineStrength = 'STRONG' | 'LIKELY' | 'POSSIBLE';

export type PartyVerdict =
  | 'NOT_CHECKED' // hóa đơn sai, dừng ở bước hóa đơn
  | 'PAID' // đã thu đủ; phiếu có hóa đơn thì mọi phiếu thu đã gắn sao kê
  | 'PAID_NO_EVIDENCE' // sổ ghi đủ nhưng có phiếu thu chưa gắn sao kê
  | 'OVERPAID'
  | 'UNDERPAID' // đã thu một phần, còn thiếu
  | 'UNDERPAID_NO_EVIDENCE'
  | 'UNPAID' // chưa ghi nhận khoản nào
  | 'MONEY_FOUND_EXACT' // sao kê có tiền chưa ghi phiếu thu, vừa đủ số nợ
  | 'MONEY_FOUND_LESS'
  | 'MONEY_FOUND_MORE';

export interface DiagnosisCase {
  id: string;
  code: string;
  plate: string | null;
  customerName: string | null;
  insurerName: string | null;
  issuedDate: string;
  completedDate: string | null;
  total: number;
  hasVatInvoice: boolean;
}

export interface DiagnosisDebt {
  party: DiagnosisParty;
  expected: number;
  paid: number;
  outstanding: number;
}

export interface DiagnosisInvoice {
  id: string;
  /** V2: `finance_invoices` (mở được bằng drawer hóa đơn). V1: chỉ có ở `erp_invoices`. */
  source: 'V2' | 'V1';
  serialNo: string | null;
  invoiceNo: string;
  invoiceDate: string | null;
  buyerName: string | null;
  total: number;
}

export interface DiagnosisReceipt {
  id: string;
  code: string;
  party: DiagnosisParty;
  date: string | null;
  amount: number;
  method: string | null;
  /** Phần tiền của phiếu thu chưa chia cho phiếu dịch vụ nào. */
  unallocated: number;
  /** Dòng tiền đã gắn ở V2 hoặc V1. */
  linkedLineId: string | null;
}

export interface DiagnosisBankLine {
  id: string;
  code: string | null;
  sourceType: string;
  /** Tài khoản công ty nhận tiền; null khi là sổ quỹ. */
  bankAccountId: string | null;
  date: string;
  amount: number;
  senderName: string | null;
  description: string | null;
  isInternal: boolean;
  /** Tiền trên dòng này đã được phiếu thu của phiếu dịch vụ khác dùng. */
  usedByOthers: number;
  usedByCaseCodes: string[];
  /** Mọi phiếu còn hiệu lực đang gắn dòng này; có thì không lập thêm phiếu thu. */
  receiptCodes: string[];
  confirmation: {
    id: string;
    party: DiagnosisParty;
    byName: string | null;
    at: string;
  } | null;
}

export interface DiagnosisInput {
  case: DiagnosisCase;
  debts: DiagnosisDebt[];
  invoices: DiagnosisInvoice[];
  receipts: DiagnosisReceipt[];
  bankLines: DiagnosisBankLine[];
}

export interface BankLineView {
  id: string;
  code: string | null;
  sourceType: string;
  bankAccountId: string | null;
  date: string;
  amount: number;
  /** Phần còn lại sau khi trừ các phiếu dịch vụ khác đã dùng. */
  available: number;
  senderName: string | null;
  description: string | null;
  signals: BankLineSignal[];
  strength: BankLineStrength;
  usedByCaseCodes: string[];
  /** Mọi phiếu còn hiệu lực đang gắn dòng này; có thì không lập thêm phiếu thu. */
  receiptCodes: string[];
  confirmation: DiagnosisBankLine['confirmation'];
}

export interface ReceiptView {
  id: string;
  code: string;
  date: string | null;
  amount: number;
  method: string | null;
  unallocated: number;
  evidence: ReceiptEvidence;
  bankLine: BankLineView | null;
}

export interface PartyDiagnosis extends DiagnosisDebt {
  verdict: PartyVerdict;
  /** Tiền thấy trên sao kê (đúng biển số, mã, hoặc tên) nhưng chưa ghi phiếu thu. */
  foundAmount: number;
  /** Số còn thiếu (dương) hoặc dư (âm) sau khi tính cả tiền tìm thấy. */
  difference: number;
  receipts: ReceiptView[];
  candidates: BankLineView[];
}

export interface CaseDiagnosis {
  caseId: string;
  caseCode: string;
  licensePlate: string | null;
  customerName: string | null;
  insurerName: string | null;
  completedDate: string | null;
  total: number;
  outstanding: number;
  invoice: {
    status: InvoiceCheckStatus;
    expected: number;
    actual: number;
    difference: number;
    items: DiagnosisInvoice[];
  };
  /** Phần khách + phần bảo hiểm trên sổ nợ lệch với tổng phiếu. */
  ledgerDifference: number;
  parties: PartyDiagnosis[];
}
