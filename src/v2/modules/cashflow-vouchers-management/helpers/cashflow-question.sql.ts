import {
  escapeSqlLike,
  normalizeSearchKeyword,
  normalizeSqlTextExpr,
} from '@/common/utils/query-builder.util';
import { PARTNER_DISPLAY_SQL } from './cashflow-management-columns';
import {
  invoiceEqualsSql,
  voucherIdsByInvoiceSql,
} from './cashflow-number-search.sql';
import type { CashflowQuestionTerms } from './cashflow-question.rules';

export interface CashflowQuestionCondition {
  sql: string;
  params: Record<string, unknown>;
}

/** Dãy số ngắn hơn mức này dễ trùng một phần số tài khoản hoặc mã khác trong diễn giải. */
const MIN_CONTAINED_DIGITS = 6;

const CODE_COLUMNS = ['v.reference_number', 'v.description', 'v.note'];
const NUMBER_COLUMNS = [
  'v.reference_number',
  'v.correspondent_account',
  'v.description',
];
const TEXT_COLUMNS = [
  PARTNER_DISPLAY_SQL,
  'v.correspondent_name',
  'v.description',
  'v.note',
];

const contains = (columns: string[], param: string) =>
  columns.map((c) => `${c} ILIKE :${param}`).join(' OR ');

const byInvoice = (param: string) =>
  `v.id IN (${voucherIdsByInvoiceSql(invoiceEqualsSql(param))})`;

const pad = (n: number) => String(n).padStart(2, '0');

/** Điều kiện (alias `v`) cho từng nhóm trong câu hỏi: trong nhóm nối OR, giữa các nhóm nối AND. */
export function cashflowQuestionConditions(
  terms: CashflowQuestionTerms,
): CashflowQuestionCondition[] {
  const group = <T>(
    items: T[],
    name: string,
    build: (item: T, param: string) => CashflowQuestionCondition,
  ): CashflowQuestionCondition[] => {
    if (!items.length) return [];
    const parts = items.map((item, i) => build(item, `cfq_${name}_${i}`));
    return [
      {
        sql: `(${parts.map((p) => p.sql).join(' OR ')})`,
        params: Object.assign({}, ...parts.map((p) => p.params)) as Record<
          string,
          unknown
        >,
      },
    ];
  };

  return [
    ...group(terms.dates, 'date', ({ day, month, year }, p) =>
      year
        ? {
            sql: `v.trans_date = :${p}`,
            params: { [p]: `${year}-${pad(month)}-${pad(day)}` },
          }
        : {
            sql: `to_char(v.trans_date, 'MM-DD') = :${p}`,
            params: { [p]: `${pad(month)}-${pad(day)}` },
          },
    ),
    ...group(terms.amounts, 'amount', (amount, p) => ({
      sql: `v.amount = :${p}`,
      params: { [p]: amount },
    })),
    ...group(terms.invoiceNos, 'invoice', (no, p) => ({
      sql: byInvoice(p),
      params: { [p]: no },
    })),
    ...group(terms.numbers, 'number', (digits, p) => {
      const loose = digits.length >= MIN_CONTAINED_DIGITS;
      // Tham số riêng cho số tiền: Postgres chỉ suy ra một kiểu cho mỗi tham số, dùng chung với
      // `lower(:p)` của số hóa đơn thì thành `lower(numeric)`.
      return {
        sql: [
          `v.amount = CAST(:${p}_amt AS numeric)`,
          byInvoice(p),
          ...(loose ? [contains(NUMBER_COLUMNS, `${p}_like`)] : []),
        ].join(' OR '),
        params: {
          [p]: digits,
          [`${p}_amt`]: digits,
          ...(loose ? { [`${p}_like`]: `%${digits}%` } : {}),
        },
      };
    }),
    ...group(terms.codes, 'code', (code, p) => ({
      sql: `${byInvoice(p)} OR ${contains(CODE_COLUMNS, `${p}_like`)}`,
      params: { [p]: code, [`${p}_like`]: `%${escapeSqlLike(code)}%` },
    })),
    ...group(terms.texts, 'text', (text, p) => ({
      sql: TEXT_COLUMNS.map(
        (c) => `${normalizeSqlTextExpr(c)} LIKE :${p} ESCAPE '\\'`,
      ).join(' OR '),
      params: { [p]: `%${escapeSqlLike(normalizeSearchKeyword(text))}%` },
    })),
  ];
}
