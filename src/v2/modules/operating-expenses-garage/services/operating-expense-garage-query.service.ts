import { Injectable } from '@nestjs/common';
import {
  garageDepreciation,
  type GarageDepreciationRow,
} from '../helpers/garage-depreciation';
import {
  garagePayroll,
  type GaragePayrollRow,
} from '../helpers/garage-payroll';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';

import { applyBranchIdsFilter } from '@/common/utils/branch-ids-filter.util';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyListSummaries,
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseFilterRecord,
  parseListFilterPayload,
  parseSummaryKeys,
  resolveTableColumn,
  SummaryMetric,
  TableFilterPayload,
  TableOptionsPage,
} from '@/common/utils/table-query';
import {
  BranchSummaryRow,
  findBranchSummaries,
} from '@/v2/core/platform/branches';
import { QueryOperatingExpenseGarageDto } from '../dto/query-operating-expense-garage.dto';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  OPEX_SEARCH_COLUMNS,
  OPEX_SUMMARY_COLUMNS,
  OPEX_TABLE_COLUMNS,
  takeBranchFilter,
} from '../helpers/operating-expense-garage.columns';

const DEFAULT_SUMMARY_KEYS = OPEX_SUMMARY_COLUMNS.map((c) => c.key);

export interface OpexPageResult {
  items: OperatingExpenseGarage[];
  total: number;
  page: number;
  pageSize: number;
  summaries: Record<string, SummaryMetric | null>;
}

/** Đọc opex garage V2: lọc, sắp xếp, phân trang, tổng, gợi ý giá trị cột. Chỉ đọc dòng chưa xóa mềm. */
@Injectable()
export class OperatingExpenseGarageQueryService {
  constructor(
    @InjectRepository(OperatingExpenseGarage)
    private readonly repo: Repository<OperatingExpenseGarage>,
  ) {}

  depreciation(from: string, to: string): Promise<GarageDepreciationRow[]> {
    return garageDepreciation(this.repo.manager, from, to);
  }

  payroll(from: string, to: string): Promise<GaragePayrollRow[]> {
    return garagePayroll(this.repo.manager, from, to);
  }

  /** `headerBranchId`: chi nhánh đang chọn (header `x-erp-branch-id`), ưu tiên hơn `query.branchId`. */
  async findAll(
    query: QueryOperatingExpenseGarageDto,
    headerBranchId?: string,
  ): Promise<OpexPageResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.buildListQuery(query, headerBranchId);

    const requested = parseSummaryKeys(query.summary_keys);
    const summaries = await applyListSummaries(qb, {
      columns: OPEX_SUMMARY_COLUMNS,
      keys: requested.length ? requested : DEFAULT_SUMMARY_KEYS,
      page,
      pageSize,
      tieBreaker: 'o.id',
    });

    const [items, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize, summaries };
  }

  /** Toàn bộ dòng khớp bộ lọc của bảng (không phân trang) cho xuất Excel; chặn trên `limit` dòng. */
  findForExport(
    query: QueryOperatingExpenseGarageDto,
    headerBranchId: string | undefined,
    limit: number,
  ): Promise<OperatingExpenseGarage[]> {
    return this.buildListQuery(query, headerBranchId).take(limit).getMany();
  }

  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
    headerBranchId?: string,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(OPEX_TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);

    const qb = this.baseQuery();
    this.applyScope(qb, {}, headerBranchId);
    const { payload, branchValues } = takeBranchFilter(toPayload(filters));
    if (branchValues.length) {
      applyBranchIdsFilter(qb, branchValues, 'colOptBranchIds', 'o.branchIds');
    }
    applyTableFilters(qb, payload, OPEX_TABLE_COLUMNS, 'col_opt', column);
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  findById(id: string): Promise<OperatingExpenseGarage | null> {
    return this.baseQuery().andWhere('o.id = :id', { id }).getOne();
  }

  /** Chi nhánh (chưa xóa) của các dòng trong trang, một query cho cả trang. */
  findBranches(
    rows: Pick<OperatingExpenseGarage, 'branchIds'>[],
  ): Promise<Map<string, BranchSummaryRow>> {
    return findBranchSummaries(
      this.repo.manager,
      rows.flatMap((r) => r.branchIds ?? []),
    );
  }

  /** Bộ lọc, tìm kiếm và sắp xếp chung của list và xuất Excel. */
  private buildListQuery(
    query: QueryOperatingExpenseGarageDto,
    headerBranchId?: string,
  ): SelectQueryBuilder<OperatingExpenseGarage> {
    const qb = this.baseQuery();
    this.applyScope(qb, query, headerBranchId);

    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        OPEX_SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }

    const { payload, branchValues } = takeBranchFilter(
      parseListFilterPayload(query),
    );
    if (branchValues.length) {
      applyBranchIdsFilter(qb, branchValues, 'filterBranchIds', 'o.branchIds');
    }
    applyTableFilters(qb, payload, OPEX_TABLE_COLUMNS, 'filter');
    applyTableSort(
      qb,
      query.sort,
      OPEX_TABLE_COLUMNS,
      { sql: 'o.periodStart', direction: 'DESC' },
      'o.id',
    );
    return qb;
  }

  private baseQuery(): SelectQueryBuilder<OperatingExpenseGarage> {
    return this.repo
      .createQueryBuilder('o')
      .where('o.isDeleted = :isDeleted', { isDeleted: false });
  }

  /** Khoảng kỳ, nhóm chi phí, nguồn và chi nhánh đang chọn. */
  private applyScope(
    qb: SelectQueryBuilder<OperatingExpenseGarage>,
    query: Pick<
      QueryOperatingExpenseGarageDto,
      'periodFrom' | 'periodTo' | 'costGroup' | 'source' | 'branchId'
    >,
    headerBranchId?: string,
  ): void {
    if (query.periodFrom) {
      qb.andWhere('o.periodStart >= :periodFrom', {
        periodFrom: `${query.periodFrom}-01`,
      });
    }
    if (query.periodTo) {
      qb.andWhere('o.periodStart <= :periodTo', {
        periodTo: `${query.periodTo}-01`,
      });
    }
    if (query.costGroup) {
      qb.andWhere('o.costGroup = :costGroup', { costGroup: query.costGroup });
    }
    if (query.source) {
      qb.andWhere('o.source = :source', { source: query.source });
    }
    const branchId = headerBranchId ?? query.branchId;
    if (branchId) {
      qb.andWhere(':scopeBranchId = ANY(o.branchIds)', {
        scopeBranchId: branchId,
      });
    }
  }
}

/** Nhận cả payload đầy đủ lẫn dạng rút gọn `{ cột: [giá trị] }` từ bảng V2. */
function toPayload(raw: unknown): TableFilterPayload {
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
