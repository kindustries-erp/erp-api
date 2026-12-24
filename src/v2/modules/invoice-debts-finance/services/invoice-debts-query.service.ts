import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import {
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseListFilterPayload,
  parseOptionsFilterPayload,
  parseSummaryKeys,
  resolveTableColumn,
  type TableOptionsPage,
} from '@/common/utils/table-query';

import type {
  InvoiceDebtListResponseDto,
  InvoiceDebtRowDto,
} from '../dto/invoice-debts-response.dto';
import type {
  InvoiceDebtColumnOptionsDto,
  InvoiceDebtPartnerType,
  QueryInvoiceDebtsDto,
} from '../dto/query-invoice-debts.dto';
import {
  PARTNER_DEBT_COLUMNS,
  PARTNER_DEBT_SUMMARY_COLUMNS,
  PARTNER_DEBTS_SQL,
  PAYMENT_STATUS_SQL,
} from '../helpers/invoice-debts.sql';

const OPTIONS_PAGE_SIZE = 20;
const TIE_BREAKER = 'p.id';

type Row = Record<string, string | number | Date | null>;

const toDay = (value: string | number | Date | null): string | null => {
  if (value == null) return null;
  if (value instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
};

const toRow = (row: Row): InvoiceDebtRowDto => ({
  id: String(row.id),
  taxCode: row.tax_code == null ? null : String(row.tax_code),
  partnerName: row.partner_name == null ? null : String(row.partner_name),
  invoiceCount: Number(row.invoice_count),
  totalAmount: Number(row.total_amount),
  paidAmount: Number(row.paid_amount),
  balanceAmount: Number(row.balance_amount),
  maxAgingDays: row.max_aging_days == null ? null : Number(row.max_aging_days),
  lastInvoiceDate: toDay(row.last_invoice_date),
});

/** Tổng hợp công nợ theo đối tác từ hóa đơn V2 (`finance_invoices`). Chỉ đọc. */
@Injectable()
export class InvoiceDebtsQueryService {
  constructor(private readonly dataSource: DataSource) {}

  /** Bảng nguồn `p`: mỗi đối tác một dòng, đã khóa chiều hóa đơn và chi nhánh. */
  private baseQuery(
    partnerType: InvoiceDebtPartnerType | undefined,
    scopeBranchId: string | undefined,
  ): SelectQueryBuilder<Row> {
    return this.dataSource
      .createQueryBuilder()
      .from<Row>(PARTNER_DEBTS_SQL, 'p')
      .setParameters({
        direction: partnerType === 'SUPPLIER' ? 'IN' : 'OUT',
        branchId: scopeBranchId ?? null,
      });
  }

  async list(
    query: QueryInvoiceDebtsDto,
    scopeBranchId?: string,
  ): Promise<InvoiceDebtListResponseDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const qb = this.baseQuery(query.partner_type, scopeBranchId).select('p.*');

    const keyword = query.search?.trim();
    if (keyword)
      qb.andWhere('(p.partner_name ILIKE :kw OR p.tax_code ILIKE :kw)', {
        kw: `%${keyword.replace(/[\\%_]/g, '\\$&')}%`,
      });
    if (query.payment_status)
      qb.andWhere(PAYMENT_STATUS_SQL[query.payment_status]);
    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      PARTNER_DEBT_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      query.sort,
      PARTNER_DEBT_COLUMNS,
      { sql: 'p.balance_amount', direction: 'DESC' },
      TIE_BREAKER,
      { nullsLast: true },
    );

    // Tổng tính trên toàn bộ dòng khớp bộ lọc nên phải gọi trước khi phân trang.
    const summaries = await applyListSummaries(qb, {
      columns: PARTNER_DEBT_SUMMARY_COLUMNS,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: TIE_BREAKER,
    });
    // Bảng nguồn là truy vấn con nên không dùng được `getCount()` (cần metadata entity).
    const [count, rows] = await Promise.all([
      qb
        .clone()
        .select('COUNT(*)', 'total')
        .orderBy()
        .getRawOne<{ total: string }>(),
      qb
        .clone()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany<Row>(),
    ]);
    return toPaginatedResult(
      rows.map(toRow),
      page,
      pageSize,
      Number(count?.total ?? 0),
      summaries,
    );
  }

  /** Gợi ý giá trị một cột, trong đúng chiều hóa đơn và chi nhánh của danh sách. */
  async columnOptions(
    query: InvoiceDebtColumnOptionsDto,
    scopeBranchId?: string,
  ): Promise<TableOptionsPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? OPTIONS_PAGE_SIZE;
    const column = query.column ?? '';
    const def = resolveTableColumn(PARTNER_DEBT_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery(query.partner_type, scopeBranchId);
    applyTableFilters(
      qb,
      parseOptionsFilterPayload(query.filters),
      PARTNER_DEBT_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, query.search, page, pageSize);
  }
}
