import type {
  Balance,
  DocumentRef,
  FlowIssue,
  FlowIssueSeverity,
} from '../contracts/flow.contract';

/** Số chữ số lẻ khi tính số dư. */
export const MONEY_DIGITS = 2;
export const QUANTITY_DIGITS = 3;

/** Số từ DB (numeric trả về chuỗi), từ DTO hoặc rỗng (tính là 0). */
export type BalanceAmount = number | string | null | undefined;

export interface BalanceInput {
  total: BalanceAmount;
  used?: BalanceAmount;
  adding?: BalanceAmount;
}

/**
 * Dựng số dư của một chứng từ. Tính trên đơn vị nhỏ nhất để không lệch dấu phẩy động.
 * `remaining` giữ số âm khi vượt, để flow tự quyết định báo lỗi.
 */
export function toBalance(
  ref: DocumentRef,
  input: BalanceInput,
  digits: number = MONEY_DIGITS,
): Balance {
  const scale = 10 ** digits;
  const units = (value: BalanceAmount): number => {
    const n = Number(value ?? 0);
    if (!Number.isFinite(n)) {
      throw new Error(`Số dư không hợp lệ (${ref.type} ${ref.id}): ${value}`);
    }
    return Math.round(n * scale);
  };
  const total = units(input.total);
  const used = units(input.used);
  const adding = units(input.adding);
  return {
    ref,
    total: total / scale,
    used: used / scale,
    adding: adding / scale,
    remaining: (total - used - adding) / scale,
  };
}

export interface FlowIssueOptions {
  /** Mặc định `error`. */
  severity?: FlowIssueSeverity;
  ref?: DocumentRef | null;
  rowNumber?: number | null;
}

/** Dựng một `FlowIssue` đủ trường; không nói gì thêm thì là lỗi chặn lệnh. */
export function issue(
  code: string,
  message: string,
  options: FlowIssueOptions = {},
): FlowIssue {
  return {
    code,
    severity: options.severity ?? 'error',
    message,
    ref: options.ref ?? null,
    rowNumber: options.rowNumber ?? null,
  };
}
