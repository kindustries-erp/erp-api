/** Một dòng sao kê đã đọc từ file. */
export interface ParsedStatementRow {
  /** Số dòng trên sheet (đánh số từ 1). */
  rowNumber?: number;
  transactedAt: Date;
  efdDate: Date | null;
  referenceNumber: string | null;
  debitAmount: number;
  creditAmount: number;
  balance: number | null;
  seqNo: string | null;
  stt: number | null;
  description: string | null;
  correspondentName: string | null;
  correspondentAccount: string | null;
  correspondentBank: string | null;
}

/** Dòng có vấn đề: `error` chặn import, `warning` chỉ báo (dòng đó không được ghi). */
export interface StatementIssue {
  row: number;
  column?: string;
  message: string;
  severity: 'error' | 'warning';
}

/** Parser ngân hàng gọi khi phải bỏ một dòng có số tiền, để không mất dòng âm thầm. */
export type ReportIssue = (issue: StatementIssue) => void;

export type StatementFormat = 'TEMPLATE' | 'TCB' | 'BIDV' | 'CASH';

/** Kết quả đọc một file. */
export interface ParsedStatementFile {
  fileName: string;
  format: StatementFormat;
  rows: ParsedStatementRow[];
  issues: StatementIssue[];
}
