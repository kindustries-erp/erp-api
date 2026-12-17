import {
  AccountRef,
  ClassificationDirection,
  DEFAULT_CLASSIFICATION_CODE,
  SuggestedAccounting,
} from '../contracts/chart-of-accounts-core.contract';

export interface RuleAccounts {
  direction: ClassificationDirection;
  classificationCode: string;
  debitAccountId: string | null;
  creditAccountId: string | null;
  vatAccountId: string | null;
}

/** Quy tắc và tài khoản đã nạp sẵn một lần cho cả trang, tránh truy vấn theo từng dòng. */
export interface SuggestionBook {
  rules: ReadonlyMap<string, RuleAccounts>;
  accounts: ReadonlyMap<string, AccountRef>;
}

export interface SuggestionInput {
  direction: ClassificationDirection;
  /** `null` = chứng từ chưa phân loại. */
  code: string | null;
  /** Dùng quy tắc `*` khi không khớp mã. */
  useDefault?: boolean;
  /** Tài khoản tiền của chứng từ (ngân hàng, sổ quỹ): điền vế còn trống. */
  moneyAccountId?: string | null;
}

export const ruleKey = (
  direction: ClassificationDirection,
  code: string,
): string => `${direction}|${code}`;

export function suggestAccounting(
  book: SuggestionBook,
  input: SuggestionInput,
): SuggestedAccounting | null {
  const exact = input.code
    ? book.rules.get(ruleKey(input.direction, input.code))
    : undefined;
  const fallback =
    !exact && input.useDefault
      ? book.rules.get(ruleKey(input.direction, DEFAULT_CLASSIFICATION_CODE))
      : undefined;
  const rule = exact ?? fallback;
  if (!rule) return null;

  const ref = (id: string | null | undefined): AccountRef | null =>
    (id && book.accounts.get(id)) || null;
  const money = ref(input.moneyAccountId);
  return {
    debit:
      ref(rule.debitAccountId) ?? (input.direction === 'IN' ? money : null),
    credit:
      ref(rule.creditAccountId) ?? (input.direction === 'OUT' ? money : null),
    vat: ref(rule.vatAccountId),
    isFallback: !exact,
  };
}
