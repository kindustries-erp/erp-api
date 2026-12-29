import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { applyBranchIdsFilter } from '@/common/utils/branch-ids-filter.util';
import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { QueryInvoiceDto } from '../dto/query-invoice.dto';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  BranchSummaryRow,
  findBranchSummaries,
} from '@/v2/core/platform/branches';
import {
  applyDateBounds,
  applyTableFilters,
  applyListSummaries,
  applyTableSort,
  computeTableSummaries,
  findTableColumnOptions,
  parseFilterRecord,
  parseOptionsFilterPayload,
  parseSummaryKeys,
  resolveTableColumn,
  SummaryMetric,
  TableDateRange,
  TableFilterPayload,
  TableOperatorFilter,
  emptyOptionsPage,
  TableOptionsPage,
} from '@/common/utils/table-query';
import {
  INVOICE_EXCLUDED_COLUMNS,
  INVOICE_SEARCH_COLUMNS,
  INVOICE_SUMMARY_COLUMNS,
  INVOICE_TABLE_COLUMNS,
  PDF_STATUS_SQL,
  takeInvoiceBranchFilter,
} from '../helpers/invoice-table-columns';
import { countedTaxStatusSql } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import {
  applyNetOffJoin,
  INVOICE_AMOUNT_FIELDS,
  type InvoiceAmounts,
  readInvoiceAmounts,
} from '../helpers/invoice-netoff.helper';

/** Đếm file đính kèm chưa xóa của hóa đơn (bảng `file_attachments`, owner INVOICE). */
export const ATTACHMENT_COUNT_SQL = `(SELECT COUNT(*)::int FROM file_attachments fa WHERE fa.owner_type = 'INVOICE' AND fa.owner_id = e.id AND fa.is_deleted = false)`;

export type InvoicePdfStatus = 'AVAILABLE' | 'FAILED' | 'MISSING';

/** Hóa đơn kèm các số công nợ (tính trong SQL, không lưu cột). */
export type FinanceInvoiceListRow = Invoice &
  InvoiceAmounts & { attachmentCount: number; pdfStatus: InvoicePdfStatus };
export type InvoiceListRow = FinanceInvoiceListRow;

export interface InvoiceCategoryRef {
  code: string;
  name: string;
}

export interface ExcludedInvoices {
  count: number;
  totalAmount: number;
}

export interface InvoicePageResult {
  items: FinanceInvoiceListRow[];
  total: number;
  page: number;
  pageSize: number;
  summaries: Record<string, SummaryMetric | null>;
  /** HĐ bị thay thế/hủy trong bộ lọc, không nằm trong `summaries`. */
  excluded?: ExcludedInvoices;
}

/** Đọc dữ liệu: lọc, sắp xếp, phân trang, gợi ý giá trị cột và tổng. Chỉ đọc các dòng chưa xóa mềm. */
@Injectable()
export class FinanceInvoiceQueryService {
  constructor(
    @InjectRepository(Invoice)
    private readonly repo: Repository<Invoice>,
    @InjectRepository(InvoiceItem)
    private readonly itemRepo: Repository<InvoiceItem>,
  ) {}

  async findAll(
    query: QueryInvoiceDto,
    scopeBranchId?: string,
  ): Promise<InvoicePageResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery(scopeBranchId);

    const keyword = query.search?.trim();
    if (keyword && INVOICE_SEARCH_COLUMNS.length > 0) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        INVOICE_SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }

    const { payload, branchValues } = takeInvoiceBranchFilter(
      this.readFilters(query),
    );
    if (branchValues.length) {
      applyBranchIdsFilter(qb, branchValues, 'branchIds', 'e.branchIds');
    }
    applyTableFilters(qb, payload, INVOICE_TABLE_COLUMNS, 'filter');
    this.applyDirectParams(qb, query);
    applyDateBounds(
      qb,
      'e.invoiceDate',
      query.date_from,
      query.date_to,
      'legacy',
    );
    applyTableSort(
      qb,
      query.sort,
      INVOICE_TABLE_COLUMNS,
      { sql: 'e.invoiceDate', direction: 'DESC' },
      'e.id',
    );

    // Tổng theo summary_keys trên toàn bộ dòng khớp, nên phải gọi trước khi phân trang
    const summaries = await applyListSummaries(qb, {
      columns: INVOICE_SUMMARY_COLUMNS,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: 'e.id',
    });
    const excluded = await computeTableSummaries(qb, INVOICE_EXCLUDED_COLUMNS);
    const total = await qb.clone().getCount();

    // offset/limit thay cho skip/take: tránh subquery DISTINCT khi sắp xếp theo biểu thức cấn trừ
    INVOICE_AMOUNT_FIELDS.forEach(({ key, sql }) => qb.addSelect(sql, key));
    const { entities, raw } = await qb
      .addSelect(ATTACHMENT_COUNT_SQL, 'attachmentCount')
      .addSelect(PDF_STATUS_SQL, 'pdfStatus')
      .offset((page - 1) * pageSize)
      .limit(pageSize)
      .getRawAndEntities<Record<string, unknown>>();

    // Cột raw của alias `e` có dạng `e_<tên cột DB>`, nên id là `e_id`
    const extras = new Map(raw.map((row) => [String(row.e_id), row]));
    const items = entities.map((entity) => {
      const extra = extras.get(entity.id);
      return Object.assign(entity, {
        ...readInvoiceAmounts(extra),
        attachmentCount: Number(extra?.attachmentCount ?? 0),
        pdfStatus: (extra?.pdfStatus ?? 'MISSING') as InvoicePdfStatus,
      });
    });
    return {
      items,
      total,
      page,
      pageSize,
      summaries,
      excluded: {
        count: excluded.count ?? 0,
        totalAmount: excluded.totalAmount ?? 0,
      },
    };
  }

  /** Gợi ý giá trị của một cột, áp dụng bộ lọc của các cột khác. */
  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
    scopeBranchId?: string,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(INVOICE_TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);

    const qb = this.baseQuery(scopeBranchId);
    const { payload, branchValues } = takeInvoiceBranchFilter(
      parseOptionsFilterPayload(filters),
    );
    if (branchValues.length) {
      applyBranchIdsFilter(qb, branchValues, 'colOptBranchIds', 'e.branchIds');
    }
    applyTableFilters(qb, payload, INVOICE_TABLE_COLUMNS, 'col_opt', column);
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  findById(id: string): Promise<Invoice | null> {
    return this.repo.findOne({ where: { id, isDeleted: false } });
  }

  /** Các số công nợ của một hóa đơn, cùng biểu thức với danh sách. */
  async findAmounts(id: string): Promise<InvoiceAmounts> {
    const qb = this.baseQuery().andWhere('e.id = :id', { id }).select('e.id');
    INVOICE_AMOUNT_FIELDS.forEach(({ key, sql }) => qb.addSelect(sql, key));
    return readInvoiceAmounts(await qb.getRawOne<Record<string, unknown>>());
  }

  /** Dòng hàng theo thứ tự trên hóa đơn; dòng chưa có số thứ tự xếp cuối. */
  findItems(invoiceId: string): Promise<InvoiceItem[]> {
    return this.itemRepo.find({
      where: { invoiceId },
      order: {
        lineNo: { direction: 'ASC', nulls: 'LAST' },
        createdAt: 'ASC',
        id: 'ASC',
      },
    });
  }

  /**
   * Trả về các id chi nhánh còn hoạt động. Chỉ lấy chi nhánh chưa xóa mềm (`is_deleted = false`)
   * và còn `is_active`. Dùng để kiểm tra trước khi gán chi nhánh.
   */
  async findExistingBranchIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows: { id: string }[] = await this.repo.query(
      'SELECT id FROM branches_management WHERE id = ANY($1::uuid[]) AND is_deleted = false AND is_active = true',
      [ids],
    );
    return rows.map((row) => row.id);
  }

  /** Chi nhánh (chưa xóa) của các hóa đơn, nạp một query duy nhất. */
  findBranches(
    rows: Pick<Invoice, 'branchIds'>[],
  ): Promise<Map<string, BranchSummaryRow>> {
    return findBranchSummaries(
      this.repo.manager,
      rows.flatMap((row) => row.branchIds ?? []),
    );
  }

  /** Mã và tên phân loại của các hóa đơn (kể cả danh mục đã xóa), một query duy nhất. */
  async findCategories(
    rows: Pick<Invoice, 'categoryId'>[],
  ): Promise<Map<string, InvoiceCategoryRef>> {
    const ids = [
      ...new Set(
        rows.map((row) => row.categoryId).filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return new Map();
    const found: (InvoiceCategoryRef & { id: string })[] =
      await this.repo.query(
        'SELECT id, code, name FROM categories_management WHERE id = ANY($1::uuid[])',
        [ids],
      );
    return new Map(found.map(({ id, code, name }) => [id, { code, name }]));
  }

  /** Danh mục phân loại hóa đơn còn dùng được. */
  async isSelectableCategory(id: string): Promise<boolean> {
    const rows: unknown[] = await this.repo.query(
      `SELECT 1 FROM categories_management
        WHERE id = $1 AND module_key = 'INVOICE' AND is_deleted = false AND is_active = true`,
      [id],
    );
    return rows.length > 0;
  }

  /** Số liệu chip tab tháng hiện tại (theo giờ VN) theo khung `V2StatsResponse`. */
  async getStats(now: Date = new Date(), scopeBranchId?: string) {
    const vnMonth = new Date(now.getTime() + 7 * 3600 * 1000)
      .toISOString()
      .slice(0, 7);
    const monthStart = `${vnMonth}-01`;
    const rows: {
      direction: string;
      count: string;
      totalAmount: string;
      preVatAmount: string;
    }[] = await this.scopeStats(
      this.repo.createQueryBuilder('inv'),
      scopeBranchId,
    )
      .select('inv.direction', 'direction')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(inv.total_amount), 0)', 'totalAmount')
      .addSelect('COALESCE(SUM(inv.pre_vat_amount), 0)', 'preVatAmount')
      .where('inv.is_deleted = false')
      .andWhere(countedTaxStatusSql('inv.tax_invoice_status'))
      .andWhere("TO_CHAR(inv.invoice_date, 'YYYY-MM-DD') >= :monthStart", {
        monthStart,
      })
      .groupBy('inv.direction')
      .getRawMany();

    const directionCount: Record<string, number> = { IN: 0, OUT: 0 };
    const directionTotal: Record<string, number> = { IN: 0, OUT: 0 };
    const directionPreVat: Record<string, number> = { IN: 0, OUT: 0 };
    for (const r of rows) {
      if (r.direction === 'IN' || r.direction === 'OUT') {
        directionCount[r.direction] = Number(r.count ?? 0) || 0;
        directionTotal[r.direction] = Number(r.totalAmount ?? 0) || 0;
        directionPreVat[r.direction] = Number(r.preVatAmount ?? 0) || 0;
      }
    }
    return {
      total: directionCount.IN + directionCount.OUT,
      groups: {
        directionCount,
        directionTotal,
        directionPreVat,
      },
      metrics: {
        monthTotal: directionTotal.OUT + directionTotal.IN,
        monthPreVat: directionPreVat.OUT + directionPreVat.IN,
        outMonthTotal: directionTotal.OUT,
        outMonthPreVat: directionPreVat.OUT,
        inMonthTotal: directionTotal.IN,
        inMonthPreVat: directionPreVat.IN,
      },
    };
  }

  /** `scopeBranchId`: chỉ lấy hóa đơn gắn chi nhánh đó (trang trong nhóm đơn vị, quyền giới hạn chi nhánh). */
  private baseQuery(scopeBranchId?: string): SelectQueryBuilder<Invoice> {
    const qb = this.repo
      .createQueryBuilder('e')
      .where('e.isDeleted = :isDeleted', { isDeleted: false });
    if (scopeBranchId) {
      qb.andWhere(':scopeBranchId = ANY(e.branchIds)', { scopeBranchId });
    }
    return applyNetOffJoin(qb);
  }

  private scopeStats(
    qb: SelectQueryBuilder<Invoice>,
    scopeBranchId?: string,
  ): SelectQueryBuilder<Invoice> {
    return scopeBranchId
      ? qb.andWhere(':scopeBranchId = ANY(inv.branch_ids)', { scopeBranchId })
      : qb;
  }

  /** Tham số lọc đứng riêng: chiều hóa đơn, MST đối tác và thẻ (tag). */
  private applyDirectParams(
    qb: SelectQueryBuilder<Invoice>,
    query: QueryInvoiceDto,
  ): void {
    if (query.direction)
      qb.andWhere('e.direction = :direction', { direction: query.direction });
    if (query.partner_tax_code)
      qb.andWhere('(e.sellerTaxCode = :ptc OR e.buyerTaxCode = :ptc)', {
        ptc: query.partner_tax_code,
      });
    if (query.tag_id)
      qb.andWhere(
        `e.id IN (SELECT entity_id FROM sys_entity_tags WHERE entity_type = 'erp_invoice' AND tag_id = :tagId)`,
        { tagId: query.tag_id },
      );
  }

  private readFilters(query: QueryInvoiceDto): TableFilterPayload {
    return {
      columnFilters: parseFilterRecord<Record<string, string[]>>(
        query.column_filters,
      ),
      columnSearch: parseFilterRecord<Record<string, string>>(
        query.column_search,
      ),
      columnOperators: parseFilterRecord<Record<string, TableOperatorFilter>>(
        query.column_operators,
      ),
      dateRanges: parseFilterRecord<Record<string, TableDateRange>>(
        query.date_ranges,
      ),
    };
  }
}

export { FinanceInvoiceQueryService as InvoiceQueryService };
