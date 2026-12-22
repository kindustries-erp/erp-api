/**
 * Chế độ kế toán của công ty, quyết định bộ chỉ tiêu báo cáo tài chính:
 * `TT200` = Thông tư 200 (B01-DN, B02-DN, B03-DN); `TT133` = Thông tư 133 (B01-DNN, B02-DNN, B03-DNN).
 */
export const ACCOUNTING_REGIMES = ['TT200', 'TT133'] as const;
export type AccountingRegime = (typeof ACCOUNTING_REGIMES)[number];
export const DEFAULT_ACCOUNTING_REGIME: AccountingRegime = 'TT133';

export const isAccountingRegime = (value: unknown): value is AccountingRegime =>
  typeof value === 'string' &&
  (ACCOUNTING_REGIMES as readonly string[]).includes(value);
