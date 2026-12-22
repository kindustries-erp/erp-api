export const ACCOUNT_TYPES = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
  'OTHER',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const CLASSIFICATION_SCOPES = ['INVOICE', 'CASHFLOW'] as const;
export type ClassificationScope = (typeof CLASSIFICATION_SCOPES)[number];

export const CLASSIFICATION_DIRECTIONS = ['IN', 'OUT'] as const;
export type ClassificationDirection =
  (typeof CLASSIFICATION_DIRECTIONS)[number];

/** Mã của quy tắc mặc định, dùng khi chứng từ chưa phân loại hoặc phân loại chưa có quy tắc. */
export const DEFAULT_CLASSIFICATION_CODE = '*';

/** Hợp đồng lõi họ chart-of-accounts-core: các trường mà mọi module con phải có. */
export interface BaseChartOfAccountContract {
  id: string;
  accountCode: string;
  accountName: string;
  isDeleted: boolean;
}

/** Cờ hóa đơn (phần `Y` của mã tài khoản con): 1 có hóa đơn, 0 không hóa đơn. */
export const INVOICE_FLAGS = [0, 1] as const;
export type InvoiceFlag = (typeof INVOICE_FLAGS)[number];

/** Chiều của một tài khoản con: tài khoản gốc + chi nhánh + cờ hóa đơn. */
export interface AccountDimension {
  baseAccountId: string;
  branchId: string;
  invoiceFlag: InvoiceFlag;
}

export interface AccountRef {
  id: string;
  code: string;
  name: string;
}

/** Tài khoản gợi ý cho một chứng từ. Chỉ để hiển thị, không phải bút toán. */
export interface SuggestedAccounting {
  debit: AccountRef | null;
  credit: AccountRef | null;
  vat: AccountRef | null;
  /** `true` khi lấy từ quy tắc mặc định `*`. */
  isFallback: boolean;
}
