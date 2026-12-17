import { CASHFLOW_MANAGEMENT_SEARCH } from './cashflow-management-columns';

/**
 * Tìm dòng tiền (alias `v`) theo từ khóa, cùng bộ trường với trang sao kê, thêm số tiền.
 * `text`, `amount` là placeholder (vd. `$9`, `$10`) nhận từ `invoiceSearchTerms`.
 */
export function cashflowSearchCondition(params: {
  text: string;
  amount: string;
}): string {
  const { text, amount } = params;
  return `(
        ${CASHFLOW_MANAGEMENT_SEARCH.map((c) => `${c} ILIKE ${text}::text`).join('\n        OR ')}
        OR (${amount}::text IS NOT NULL AND trunc(v.amount)::bigint::text LIKE ${amount}::text)
      )`;
}
