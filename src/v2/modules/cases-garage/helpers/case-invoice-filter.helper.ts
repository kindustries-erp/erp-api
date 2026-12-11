import { Brackets, type ObjectLiteral, type SelectQueryBuilder } from 'typeorm';
import { buildPagination } from '@/common/utils/paginated-result';
import { escapeSqlLike } from '@/common/utils/query-builder.util';
import {
  TABLE_BLANK_VALUE,
  type TableColumnDef,
  type TableFilterPayload,
  type TableOptionsPage,
} from '@/common/utils/table-query';

import {
  LEGACY_LINKED_INVOICE_JOIN_SQL as INVOICE_JOIN,
  legacyLinkedInvoiceFromSql,
} from '../legacy-source/legacy-case.sql';

const INVOICE_NO_EXPR = `NULLIF(TRIM(i.invoice_no), '')`;

const hasInvoiceNo = (cond: string): string =>
  `EXISTS (SELECT 1 ${INVOICE_JOIN} AND ${cond})`;

export const INVOICE_NUMBER_EXISTS_SQL = (paramName: string): string =>
  hasInvoiceNo(`${INVOICE_NO_EXPR} ILIKE :${paramName}`);

export const INVOICE_NUMBER_SORT_DEF: TableColumnDef = {
  sql: `(SELECT MIN(${INVOICE_NO_EXPR}) ${INVOICE_JOIN})`,
  type: 'text',
};

/** Lọc danh sách vụ việc theo số hóa đơn liên kết (`column_filters`, `column_search`, `column_operators`). */
export function applyInvoiceNumberFilter<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  payload: TableFilterPayload,
): void {
  const values = payload.columnFilters?.invoiceNumbers;
  if (values?.length) {
    const wantBlank = values.includes(TABLE_BLANK_VALUE);
    const nonBlank = values.filter((v) => v !== TABLE_BLANK_VALUE);
    const parts: string[] = [];
    const params: Record<string, string[]> = {};
    if (wantBlank) {
      parts.push(`NOT ${hasInvoiceNo(`${INVOICE_NO_EXPR} IS NOT NULL`)}`);
    }
    if (nonBlank.length) {
      parts.push(hasInvoiceNo(`${INVOICE_NO_EXPR} IN (:...invFilterNos)`));
      params.invFilterNos = nonBlank;
    }
    if (parts.length) qb.andWhere(`(${parts.join(' OR ')})`, params);
  }

  const search = payload.columnSearch?.invoiceNumbers?.trim();
  if (search) {
    const terms = search
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (terms.length) {
      qb.andWhere(
        new Brackets((b) => {
          terms.forEach((term, idx) => {
            const p = `invColSearch${idx}`;
            b[idx === 0 ? 'where' : 'orWhere'](
              hasInvoiceNo(`${INVOICE_NO_EXPR} ILIKE :${p}`),
              { [p]: `%${escapeSqlLike(term)}%` },
            );
          });
        }),
      );
    }
  }

  const op = payload.columnOperators?.invoiceNumbers;
  if (!op) return;
  const val = op.value?.trim() ?? '';
  switch (op.operator) {
    case 'blank':
      qb.andWhere(`NOT ${hasInvoiceNo(`${INVOICE_NO_EXPR} IS NOT NULL`)}`);
      break;
    case 'not_blank':
      qb.andWhere(hasInvoiceNo(`${INVOICE_NO_EXPR} IS NOT NULL`));
      break;
    case 'equals':
      if (val)
        qb.andWhere(hasInvoiceNo(`${INVOICE_NO_EXPR} = :invOpEq`), {
          invOpEq: val,
        });
      break;
    case 'not_equals':
      if (val)
        qb.andWhere(`NOT ${hasInvoiceNo(`${INVOICE_NO_EXPR} = :invOpNeq`)}`, {
          invOpNeq: val,
        });
      break;
    case 'contains':
      if (val)
        qb.andWhere(hasInvoiceNo(`${INVOICE_NO_EXPR} ILIKE :invOpLike`), {
          invOpLike: `%${escapeSqlLike(val)}%`,
        });
      break;
    case 'not_contains':
      if (val)
        qb.andWhere(
          `NOT ${hasInvoiceNo(`${INVOICE_NO_EXPR} ILIKE :invOpNotLike`)}`,
          { invOpNotLike: `%${escapeSqlLike(val)}%` },
        );
      break;
    case 'starts_with':
      if (val)
        qb.andWhere(hasInvoiceNo(`${INVOICE_NO_EXPR} ILIKE :invOpStart`), {
          invOpStart: `${escapeSqlLike(val)}%`,
        });
      break;
    case 'ends_with':
      if (val)
        qb.andWhere(hasInvoiceNo(`${INVOICE_NO_EXPR} ILIKE :invOpEnd`), {
          invOpEnd: `%${escapeSqlLike(val)}`,
        });
      break;
  }
}

/** Danh sách số hóa đơn distinct (phân trang) thuộc tập vụ việc đã lọc theo các cột khác. */
export async function findInvoiceNumberOptions<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  search: string | undefined,
  page: number,
  pageSize: number,
): Promise<TableOptionsPage> {
  const caseIdsSubquery = qb.clone().orderBy().select('"c"."id"');
  const baseParams = qb.getParameters();
  const q = search?.trim();
  const searchCond = q ? ` AND ${INVOICE_NO_EXPR} ILIKE :invOptSearch` : '';
  const params = q
    ? { ...baseParams, invOptSearch: `%${escapeSqlLike(q)}%` }
    : baseParams;

  const fromWhere = legacyLinkedInvoiceFromSql(
    caseIdsSubquery.getQuery(),
    ` AND ${INVOICE_NO_EXPR} IS NOT NULL${searchCond}`,
  );

  const totalRes = await qb.connection
    .createQueryBuilder()
    .select('COUNT(*)', 'total')
    .from(
      `(SELECT DISTINCT ${INVOICE_NO_EXPR} AS value ${fromWhere})`,
      'inv_opt_t',
    )
    .setParameters(params)
    .getRawOne<{ total: string }>();

  const rows = await qb.connection
    .createQueryBuilder()
    .select('inv_opt_r.value', 'value')
    .from(
      `(SELECT DISTINCT ${INVOICE_NO_EXPR} AS value ${fromWhere})`,
      'inv_opt_r',
    )
    .setParameters(params)
    .orderBy('inv_opt_r.value', 'ASC')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .getRawMany<{ value: string }>();

  return {
    items: rows.map((r) => ({ label: r.value, value: r.value })),
    pagination: buildPagination(page, pageSize, Number(totalRes?.total) || 0),
  };
}
