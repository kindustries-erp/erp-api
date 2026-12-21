import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ChartOfAccount } from '../entities/chart-of-account.entity';
import { QueryChartOfAccountDto } from '../dto/query-chart-of-account.dto';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyDateBounds,
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseFilterRecord,
  parseSummaryKeys,
  resolveTableColumn,
  SummaryMetric,
  TableColumnMap,
  TableDateRange,
  TableFilterPayload,
  TableOperatorFilter,
  TableOptionsPage,
} from '@/common/utils/table-query';

/** Cột lọc, sắp xếp và tổng (whitelist, không nhận biểu thức từ client). */
const TABLE_COLUMNS: TableColumnMap = {
  createdAt: { sql: 'e.createdAt', type: 'date' },
  created_at: { sql: 'e.createdAt', type: 'date' },
  accountCode: { sql: 'e.accountCode', type: 'text' },
  account_code: { sql: 'e.accountCode', type: 'text' },
  accountName: { sql: 'e.accountName', type: 'text' },
  account_name: { sql: 'e.accountName', type: 'text' },
  accountType: { sql: 'e.accountType', type: 'status' },
  invoiceFlag: { sql: 'e.invoiceFlag', type: 'status' },
  branchId: { sql: 'e.branchId', type: 'status' },
  account_type: { sql: 'e.accountType', type: 'status' },
  parentAccount: { sql: 'parent.accountCode', type: 'text' },
  parent_account: { sql: 'parent.accountCode', type: 'text' },
  description: { sql: 'e.description', type: 'text' },
};

/** Sắp xếp thêm được theo trạng thái; lọc trạng thái đi qua tham số `isActive`. */
const SORT_COLUMNS: TableColumnMap = {
  ...TABLE_COLUMNS,
  isActive: { sql: 'e.isActive', type: 'status' },
  is_active: { sql: 'e.isActive', type: 'status' },
};

/** Cột số được tổng qua `summary_keys` (whitelist SQL; key ngoài danh sách trả `null`). */
const SUMMARY_COLUMNS: { key: string; sql: string }[] = [];

/** Cột dùng cho ô tìm kiếm chung (ILIKE, nhiều từ khóa cách nhau bằng dấu `;`). */
const SEARCH_COLUMNS: string[] = ['e.accountCode', 'e.accountName'];

export interface ChartOfAccountPageResult {
  items: ChartOfAccount[];
  total: number;
  page: number;
  pageSize: number;
  /** Theo key trong `summary_keys`: `{ total, pageSubtotal, cumulative }` hoặc `null` */
  summaries: Record<string, SummaryMetric | null>;
}

/** Đọc dữ liệu: lọc, sắp xếp, phân trang, gợi ý giá trị cột và tổng. Chỉ đọc các dòng chưa xóa mềm. */
@Injectable()
export class ChartOfAccountQueryService {
  constructor(
    @InjectRepository(ChartOfAccount)
    private readonly repo: Repository<ChartOfAccount>,
  ) {}

  async findAll(
    query: QueryChartOfAccountDto,
  ): Promise<ChartOfAccountPageResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery();

    const keyword = query.search?.trim();
    if (keyword && SEARCH_COLUMNS.length > 0) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }

    applyTableFilters(qb, this.readFilters(query), TABLE_COLUMNS, 'filter');
    applyDateBounds(
      qb,
      'e.createdAt',
      query.date_from,
      query.date_to,
      'legacy',
    );
    applyTableSort(
      qb,
      query.sort,
      SORT_COLUMNS,
      { sql: 'e.accountCode', direction: 'ASC' },
      'e.id',
    );
    if (query.isActive) {
      qb.andWhere('e.isActive = :isActive', {
        isActive: query.isActive === 'true',
      });
    }
    if (query.postableOnly === 'true') {
      qb.andWhere('e.isPostable = :isPostable', { isPostable: true });
    }

    // Tổng theo summary_keys tính trên toàn bộ dòng khớp, nên phải gọi trước khi phân trang
    const summaries = await applyListSummaries(qb, {
      columns: SUMMARY_COLUMNS,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: 'e.id',
    });

    const [items, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize, summaries };
  }

  /** Gợi ý giá trị của một cột, áp dụng bộ lọc của các cột khác. */
  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);

    const qb = this.baseQuery();
    applyTableFilters(
      qb,
      this.toPayload(filters),
      TABLE_COLUMNS,
      'col_opt',
      column,
    );
    const options = await findTableColumnOptions(
      qb,
      def,
      search,
      page,
      pageSize,
    );
    return def.sql === TABLE_COLUMNS.parentAccount.sql
      ? this.withAccountNames(options)
      : options;
  }

  /** Mọi tài khoản còn dùng, xếp theo mã; không phân trang (danh mục nhỏ). */
  findOptions(
    isActive?: boolean,
    postableOnly = false,
  ): Promise<ChartOfAccount[]> {
    return this.repo.find({
      where: {
        isDeleted: false,
        ...(isActive === undefined ? {} : { isActive }),
        ...(postableOnly ? { isPostable: true } : {}),
      },
      order: { accountCode: 'ASC' },
    });
  }

  /** Nhãn "mã — tên" cho gợi ý lọc tài khoản mẹ; giá trị lọc vẫn là mã. */
  private async withAccountNames(
    page: TableOptionsPage,
  ): Promise<TableOptionsPage> {
    if (!page.items.length) return page;
    const found = await this.repo.find({
      where: { accountCode: In(page.items.map((i) => i.value)) },
    });
    const names = new Map(found.map((a) => [a.accountCode, a.accountName]));
    return {
      ...page,
      items: page.items.map((i) => ({
        ...i,
        label: names.has(i.value)
          ? `${i.value} — ${names.get(i.value)}`
          : i.label,
      })),
    };
  }

  findById(id: string): Promise<ChartOfAccount | null> {
    return this.repo.findOne({
      where: { id, isDeleted: false },
      relations: { parent: true },
    });
  }

  private baseQuery() {
    return this.repo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.parent', 'parent')
      .where('e.isDeleted = :isDeleted', { isDeleted: false });
  }

  private readFilters(query: QueryChartOfAccountDto): TableFilterPayload {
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

  /** Nhận cả payload đầy đủ lẫn dạng rút gọn `{ cột: [giá trị] }` từ bảng V2. */
  private toPayload(raw: unknown): TableFilterPayload {
    const parsed = parseFilterRecord<
      TableFilterPayload & Record<string, unknown>
    >(raw);
    if (!parsed) return {};
    const hasEnvelope = [
      'columnFilters',
      'columnSearch',
      'columnOperators',
      'dateRanges',
    ].some((key) => key in parsed);
    return hasEnvelope
      ? parsed
      : { columnFilters: parsed as Record<string, string[]> };
  }
}
