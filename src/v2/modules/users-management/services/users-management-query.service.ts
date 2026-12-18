import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { EmployeeManagement } from '@/v2/modules/employees-management/entities/employee-management.entity';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyDateBounds,
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseSummaryKeys,
  resolveTableColumn,
  SummaryMetric,
  TableColumnMap,
  TableDateRange,
  TableFilterPayload,
  TableOperatorFilter,
  TableOptionsPage,
} from '@/common/utils/table-query';
import {
  canViewTestAccounts,
  HIDDEN_TEST_EMAILS,
  parseStrictJsonParam,
} from '@/v2/core/platform/users';
import { ColumnOptionsQueryDto } from '../dto/column-options-query.dto';
import { QueryUserDto } from '../dto/query-user.dto';
import { UsersManagement } from '../entities/users-management.entity';

/** Cột lọc, sắp xếp (whitelist, không nhận biểu thức từ client). `emp` là nhân viên liên kết. */
const TABLE_COLUMNS: TableColumnMap = {
  email: { sql: 'e.email', type: 'text' },
  status: { sql: 'e.status', type: 'text' },
  employee: { sql: 'emp.fullName', type: 'text' },
  employeeName: { sql: 'emp.fullName', type: 'text' },
  employeeCode: { sql: 'emp.employeeCode', type: 'text' },
  lastLoginAt: { sql: 'e.lastLoginAt', type: 'date' },
  last_login_at: { sql: 'e.lastLoginAt', type: 'date' },
  createdAt: { sql: 'e.createdAt', type: 'date' },
  created_at: { sql: 'e.createdAt', type: 'date' },
};

/** Bảng users không có cột số cần tổng. */
const SUMMARY_COLUMNS: { key: string; sql: string }[] = [];

const SEARCH_COLUMNS = ['e.email', 'emp.fullName', 'emp.employeeCode'];

export interface UserPageResult {
  items: UsersManagement[];
  total: number;
  page: number;
  pageSize: number;
  summaries: Record<string, SummaryMetric | null>;
}

/** Đọc dữ liệu tài khoản: chỉ dòng chưa xóa mềm. JSON filter sai định dạng trả 400. */
@Injectable()
export class UsersManagementQueryService {
  constructor(
    @InjectRepository(UsersManagement)
    private readonly repo: Repository<UsersManagement>,
    @InjectRepository(EmployeeManagement)
    private readonly employees: Repository<EmployeeManagement>,
  ) {}

  async findAll(
    query: QueryUserDto,
    viewerEmail?: string | null,
  ): Promise<UserPageResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const filters = this.readFilters(query); // JSON sai trả 400 trước khi chạm DB
    const qb = this.baseQuery(viewerEmail);

    if (query.status) {
      qb.andWhere('e.status = :status', { status: query.status });
    }
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }
    applyTableFilters(qb, filters, TABLE_COLUMNS, 'filter');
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
      TABLE_COLUMNS,
      { sql: 'e.createdAt', direction: 'DESC' },
      'e.id',
    );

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

  async findColumnOptions(
    query: ColumnOptionsQueryDto,
    viewerEmail?: string | null,
  ): Promise<TableOptionsPage> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const def = resolveTableColumn(TABLE_COLUMNS, query.column);
    if (!def) return emptyOptionsPage(page, pageSize);

    const payload = this.toPayload(
      parseStrictJsonParam(query.filters, 'filters'),
    );
    const qb = this.baseQuery(viewerEmail);
    applyTableFilters(qb, payload, TABLE_COLUMNS, 'col_opt', query.column);
    return findTableColumnOptions(qb, def, query.search, page, pageSize);
  }

  async findById(id: string): Promise<UsersManagement | null> {
    return this.repo.findOne({ where: { id, isDeleted: false } });
  }

  /** Tài khoản theo id, trả null nếu là tài khoản test mà người xem không được thấy. */
  async findVisibleById(
    id: string,
    viewerEmail?: string | null,
  ): Promise<UsersManagement | null> {
    return this.baseQuery(viewerEmail).andWhere('e.id = :id', { id }).getOne();
  }

  /** Nhân viên theo danh sách id, trả Map để ghép vào response. */
  async findEmployeeMap(
    ids: (string | null)[],
  ): Promise<Map<string, EmployeeManagement>> {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (unique.length === 0) return new Map();
    const rows = await this.employees.find({ where: { id: In(unique) } });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Mặc định ẩn tài khoản test (người xem không phải admin@liouni.com). */
  private baseQuery(viewerEmail?: string | null) {
    const qb = this.repo
      .createQueryBuilder('e')
      .leftJoin(EmployeeManagement, 'emp', 'emp.id = e.employeeId')
      .where('e.isDeleted = :isDeleted', { isDeleted: false });
    if (!canViewTestAccounts(viewerEmail)) {
      qb.andWhere('LOWER(e.email) NOT IN (:...hiddenEmails)', {
        hiddenEmails: [...HIDDEN_TEST_EMAILS],
      });
    }
    return qb;
  }

  private readFilters(query: QueryUserDto): TableFilterPayload {
    return {
      columnFilters: parseStrictJsonParam<Record<string, string[]>>(
        query.column_filters,
        'column_filters',
      ),
      columnSearch: parseStrictJsonParam<Record<string, string>>(
        query.column_search,
        'column_search',
      ),
      columnOperators: parseStrictJsonParam<
        Record<string, TableOperatorFilter>
      >(query.column_operators, 'column_operators'),
      dateRanges: parseStrictJsonParam<Record<string, TableDateRange>>(
        query.date_ranges,
        'date_ranges',
      ),
    };
  }

  /** Nhận cả payload đầy đủ lẫn dạng rút gọn `{ cột: [giá trị] }` từ bảng V2. */
  private toPayload(
    parsed: (TableFilterPayload & Record<string, unknown>) | undefined,
  ): TableFilterPayload {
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
