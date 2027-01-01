import { Injectable } from '@nestjs/common';
import { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import { applyBranchIdsFilter } from '@/common/utils/branch-ids-filter.util';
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
  type TableFilterPayload,
  type TableOptionsPage,
} from '@/common/utils/table-query';
import { findBranchSummaries } from '@/v2/core/platform/branches';

import {
  ColumnOptionsInvoiceLinesDto,
  QueryInvoiceLinesDto,
} from '../dto/query-invoice-lines.dto';
import type { InvoiceLineListItemDto } from '../dto/invoice-line-list.dto';
import { toInvoiceLineListItem } from '../helpers/invoice-line.mapper';
import {
  INVOICE_LINE_COLUMNS,
  INVOICE_LINE_SEARCH_COLUMNS,
  INVOICE_LINE_SUMMARY_COLUMNS,
} from '../helpers/invoice-line-columns';
import {
  invoiceLineSourceParams,
  invoiceLineSourceSql,
  type InvoiceLineRow,
} from '../helpers/invoice-line-source.sql';
import { takeInvoiceBranchFilter } from '../helpers/invoice-table-columns';

const toPage = (value: number | undefined): number =>
  Math.max(1, Number(value) || 1);
const toPageSize = (value: number | undefined): number =>
  Math.max(1, Math.min(200, Number(value) || 20));

/** Bảng kê dòng hàng của nhiều hóa đơn: lọc, sắp xếp, phân trang và tổng trên số hiển thị. */
@Injectable()
export class InvoiceLinesQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async findAll(query: QueryInvoiceLinesDto, scopeBranchId?: string) {
    const page = toPage(query.page);
    const pageSize = toPageSize(query.pageSize);
    const qb = this.filteredQuery(query, scopeBranchId);
    const meta = this.countLines(qb);

    this.applySort(qb, query.sort);

    const [rows, summaries, counts] = await Promise.all([
      qb
        .clone()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany<InvoiceLineRow>(),
      applyListSummaries(qb, {
        columns: INVOICE_LINE_SUMMARY_COLUMNS,
        keys: parseSummaryKeys(query.summary_keys),
        page,
        pageSize,
        tieBreaker: 'l.id',
      }),
      meta,
    ]);
    const { total, ...extraData } = counts;
    return toPaginatedResult(
      await this.toListItems(rows),
      page,
      pageSize,
      total,
      summaries,
      extraData,
    );
  }

  /** Gợi ý giá trị của một cột, áp dụng bộ lọc của các cột khác. */
  async findColumnOptions(
    query: ColumnOptionsInvoiceLinesDto,
    scopeBranchId?: string,
  ): Promise<TableOptionsPage> {
    const page = toPage(query.page);
    const pageSize = toPageSize(query.pageSize);
    const column = resolveTableColumn(INVOICE_LINE_COLUMNS, query.column);
    if (!column) return emptyOptionsPage(page, pageSize);

    const qb = this.baseQuery(query, scopeBranchId);
    this.applyColumnFilters(
      qb,
      parseOptionsFilterPayload(query.filters),
      'col_opt',
      query.column,
    );
    return findTableColumnOptions(qb, column, query.search, page, pageSize);
  }

  /** Dòng hàng sau tìm kiếm và bộ lọc, chưa sắp xếp; dùng chung cho danh sách và file Excel. */
  filteredQuery(
    query: QueryInvoiceLinesDto,
    scopeBranchId?: string,
  ): SelectQueryBuilder<ObjectLiteral> {
    const qb = this.baseQuery(query, scopeBranchId);
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        INVOICE_LINE_SEARCH_COLUMNS,
        keyword,
        'line_search',
      );
    }
    this.applyColumnFilters(qb, parseListFilterPayload(query), 'line');
    applyDateBounds(
      qb,
      'l.invoice_date',
      query.date_from,
      query.date_to,
      'line_date',
    );
    return qb;
  }

  /** Dòng trả ra kèm mã, tên chi nhánh (nạp một query cho cả lượt). */
  async toListItems(rows: InvoiceLineRow[]): Promise<InvoiceLineListItemDto[]> {
    const branches = await findBranchSummaries(
      this.dataSource.manager,
      rows.flatMap((row) => row.branch_ids ?? []),
    );
    return rows.map((row) => toInvoiceLineListItem(row, branches));
  }

  /** Sắp xếp ổn định: mặc định hóa đơn mới trước, trong hóa đơn theo thứ tự dòng. */
  applySort(qb: SelectQueryBuilder<ObjectLiteral>, sort?: string): void {
    applyTableSort(
      qb,
      sort,
      INVOICE_LINE_COLUMNS,
      { sql: 'l.invoice_date', direction: 'DESC' },
      'l.invoice_id',
      { nullsLast: true },
    );
    qb.addOrderBy('l.line_no', 'ASC', 'NULLS LAST').addOrderBy('l.id', 'ASC');
  }

  /** Nguồn dòng hàng theo chiều và MST đối tác; `scopeBranchId` giữ lại dòng của hóa đơn thuộc chi nhánh đó. */
  baseQuery(
    query: { direction?: string; partner_tax_code?: string },
    scopeBranchId?: string,
  ): SelectQueryBuilder<ObjectLiteral> {
    const scope = {
      direction: query.direction,
      partnerTaxCode: query.partner_tax_code?.trim(),
    };
    const qb = this.dataSource
      .createQueryBuilder()
      .select('l.*')
      .from(invoiceLineSourceSql(scope), 'l')
      .setParameters(invoiceLineSourceParams(scope));
    if (scopeBranchId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM finance_invoices bi WHERE bi.id = l.invoice_id AND :scopeBranchId = ANY(bi.branch_ids))',
        { scopeBranchId },
      );
    }
    return qb;
  }

  /** Chi nhánh lưu dạng mảng nên lọc riêng, các cột còn lại theo whitelist. */
  private applyColumnFilters(
    qb: SelectQueryBuilder<ObjectLiteral>,
    filters: TableFilterPayload,
    prefix: string,
    exceptColumn?: string,
  ): void {
    const { payload, branchValues } = takeInvoiceBranchFilter(filters);
    if (branchValues.length) {
      applyBranchIdsFilter(
        qb,
        branchValues,
        `${prefix}BranchIds`,
        'l.branch_ids',
      );
    }
    applyTableFilters(qb, payload, INVOICE_LINE_COLUMNS, prefix, exceptColumn);
  }

  /** Một query cho tổng số dòng, phần đã loại khỏi tổng và số hóa đơn có tổng dòng lệch. */
  private async countLines(qb: SelectQueryBuilder<ObjectLiteral>) {
    const row = await qb
      .clone()
      .select('COUNT(*)', 'total')
      .addSelect('COUNT(*) FILTER (WHERE NOT l.is_counted)', 'lines')
      .addSelect(
        'COUNT(DISTINCT l.invoice_id) FILTER (WHERE NOT l.is_counted)',
        'invoices',
      )
      .addSelect(
        'COALESCE(SUM(l.total_amount) FILTER (WHERE NOT l.is_counted), 0)',
        'amount',
      )
      .addSelect(
        'COUNT(DISTINCT l.invoice_id) FILTER (WHERE l.invoice_unmatched)',
        'unmatched',
      )
      .getRawOne<Record<string, string>>();
    return {
      total: Number(row?.total ?? 0),
      excludedLines: {
        count: Number(row?.lines ?? 0),
        invoiceCount: Number(row?.invoices ?? 0),
        totalAmount: Number(row?.amount ?? 0),
      },
      unmatchedInvoices: Number(row?.unmatched ?? 0),
    };
  }
}
