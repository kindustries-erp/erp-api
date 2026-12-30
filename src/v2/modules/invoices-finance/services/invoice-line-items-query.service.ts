import { Injectable } from '@nestjs/common';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyDateBounds,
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

import {
  ColumnOptionsInvoiceLinesDto,
  QueryInvoiceLinesDto,
} from '../dto/query-invoice-lines.dto';
import { toInvoiceLineItem } from '../helpers/invoice-line-item.mapper';
import {
  groupInvoiceLines,
  INVOICE_LINE_ITEM_COLUMNS,
  INVOICE_LINE_ITEM_SEARCH_COLUMNS,
  INVOICE_LINE_ITEM_SUMMARY_COLUMNS,
  takeInvoiceDateRange,
  type InvoiceLineItemRow,
} from '../helpers/invoice-line-items.sql';
import { InvoiceLinesQueryService } from './invoice-lines-query.service';

const toPage = (value: number | undefined): number =>
  Math.max(1, Number(value) || 1);
const toPageSize = (value: number | undefined): number =>
  Math.max(1, Math.min(200, Number(value) || 20));

/** Bảng kê HHDV gom theo mặt hàng; tìm kiếm và bộ lọc áp trên số đã gom. */
@Injectable()
export class InvoiceLineItemsQueryService {
  constructor(private readonly lines: InvoiceLinesQueryService) {}

  async findAll(query: QueryInvoiceLinesDto, scopeBranchId?: string) {
    const page = toPage(query.page);
    const pageSize = toPageSize(query.pageSize);
    const { payload, range } = takeInvoiceDateRange(
      parseListFilterPayload(query),
    );
    const source = this.lines.baseQuery(query, scopeBranchId);
    applyDateBounds(
      source,
      'l.invoice_date',
      query.date_from ?? range.from,
      query.date_to ?? range.to,
      'item_date',
    );
    const qb = groupInvoiceLines(source);

    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        INVOICE_LINE_ITEM_SEARCH_COLUMNS,
        keyword,
        'item_search',
      );
    }
    applyTableFilters(qb, payload, INVOICE_LINE_ITEM_COLUMNS, 'item');
    const counter = qb.clone().select('COUNT(*)', 'total');

    applyTableSort(
      qb,
      query.sort,
      INVOICE_LINE_ITEM_COLUMNS,
      { sql: 'g.total_amount', direction: 'DESC' },
      'g.id',
      { nullsLast: true },
    );
    const [rows, summaries, count] = await Promise.all([
      qb
        .clone()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany<InvoiceLineItemRow>(),
      applyListSummaries(qb, {
        columns: INVOICE_LINE_ITEM_SUMMARY_COLUMNS,
        keys: parseSummaryKeys(query.summary_keys),
        page,
        pageSize,
        tieBreaker: 'g.id',
      }),
      counter.getRawOne<{ total: string }>(),
    ]);
    return toPaginatedResult(
      rows.map(toInvoiceLineItem),
      page,
      pageSize,
      Number(count?.total ?? 0),
      summaries,
    );
  }

  /** Gợi ý giá trị của một cột, áp dụng bộ lọc của các cột khác. */
  async findColumnOptions(
    query: ColumnOptionsInvoiceLinesDto,
    scopeBranchId?: string,
  ): Promise<TableOptionsPage> {
    const page = toPage(query.page);
    const pageSize = toPageSize(query.pageSize);
    const column = resolveTableColumn(INVOICE_LINE_ITEM_COLUMNS, query.column);
    if (!column) return emptyOptionsPage(page, pageSize);

    const { payload, range } = takeInvoiceDateRange(
      parseOptionsFilterPayload(query.filters),
    );
    const source = this.lines.baseQuery(query, scopeBranchId);
    applyDateBounds(
      source,
      'l.invoice_date',
      range.from,
      range.to,
      'item_date',
    );
    const qb = groupInvoiceLines(source);
    applyTableFilters(
      qb,
      payload,
      INVOICE_LINE_ITEM_COLUMNS,
      'col_opt',
      query.column,
    );
    return findTableColumnOptions(qb, column, query.search, page, pageSize);
  }
}
