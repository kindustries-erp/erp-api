import type { AccountingRegime } from '@/v2/modules/company-profile-management';

/** Sổ cần xem: tài chính (cờ Y = 1), quản trị (Y = 0) hoặc cả hai. */
export const STATEMENT_BOOKS = ['FINANCIAL', 'MANAGEMENT', 'ALL'] as const;
export type StatementBook = (typeof STATEMENT_BOOKS)[number];

export const invoiceFlagOfBook = (book: StatementBook): number | null =>
  book === 'FINANCIAL' ? 1 : book === 'MANAGEMENT' ? 0 : null;

/** Phạm vi số liệu chung của mọi báo cáo. */
export interface StatementScope {
  branchId: string | null;
  book: StatementBook;
  /** Gồm cả bút toán chờ duyệt (xem trước); mặc định chỉ bút toán đã ghi sổ. */
  includePending: boolean;
}

export type StatementLineKind = 'line' | 'total' | 'extra';

/** Một chỉ tiêu trong catalog B01/B02. */
export interface StatementLineDefinition {
  code: string;
  label: string;
  kind: StatementLineKind;
  /** Chỉ tiêu tổng: cộng (dấu +1) hoặc trừ (-1) các chỉ tiêu con. */
  formula?: readonly (readonly [code: string, sign: 1 | -1])[];
  /** Mức thụt dòng khi hiển thị (0 = nhóm lớn). */
  level?: number;
}

/** Một dòng báo cáo theo tháng; dùng chung dạng với báo cáo B03. */
export interface StatementRow extends StatementLineDefinition {
  /** B02: phát sinh từng tháng. B01: số dư cuối từng tháng. */
  months: number[];
  /** B02: cả năm. B01: số cuối năm (= tháng 12). */
  total: number;
  /** B01: số đầu năm. */
  opening?: number;
}

export interface StatementReport {
  form: string;
  regime: AccountingRegime;
  year: number;
  scope: StatementScope;
  rows: StatementRow[];
  /** Ghi chú giới hạn số liệu, hiện ngay trên báo cáo. */
  notes: StatementNoteCode[];
}

/** Phát sinh theo tháng của một TK gốc; tháng 0 là số dư trước đầu năm. */
export interface AccountMonthRow {
  code: string;
  month: number;
  debit: number;
  credit: number;
}

/** Mã ghi chú trên báo cáo (web dịch). */
export const STATEMENT_NOTE_CODES = [
  'SOURCE_POSTED',
  'SOURCE_WITH_PENDING',
  'NET_RECEIVABLE_PAYABLE',
  'NO_CLOSING_911',
  'UNASSIGNED_BRANCH_EXCLUDED',
] as const;
export type StatementNoteCode = (typeof STATEMENT_NOTE_CODES)[number];
