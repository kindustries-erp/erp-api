/**
 * Loại sổ của sổ quỹ / TK ngân hàng: Sổ tài chính (Y=1, mặc định) hoặc Sổ quản trị (Y=0).
 * Vế tiền của bút toán dòng tiền lấy cờ hóa đơn (chữ số Y của TK con) theo loại sổ này.
 */
export const FINANCE_BOOK_TYPES = ['FINANCIAL', 'MANAGEMENT'] as const;

export type FinanceBookType = (typeof FINANCE_BOOK_TYPES)[number];

export const DEFAULT_FINANCE_BOOK_TYPE: FinanceBookType = 'FINANCIAL';

/** Cờ hóa đơn (Y) của vế tiền: Sổ quản trị = 0, còn lại = 1. */
export const bookTypeInvoiceFlag = (
  bookType: string | null | undefined,
): 0 | 1 => (bookType === 'MANAGEMENT' ? 0 : 1);
