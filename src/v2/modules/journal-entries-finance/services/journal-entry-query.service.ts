import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository, SelectQueryBuilder } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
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
  TableColumnMap,
  TableDateRange,
  TableFilterPayload,
  TableOperatorFilter,
} from '@/common/utils/table-query';
import {
  JOURNAL_STATUSES,
  type JournalSourceType,
  type JournalStatus,
} from '@/v2/core/flows/posting';
import { QueryJournalEntryDto } from '../dto/query-journal-entry.dto';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import {
  toJournalEntryResponse,
  toJournalEntrySibling,
  toSourcePostingResponse,
} from '../helpers/journal-entry.mapper';

const TABLE_COLUMNS: TableColumnMap = {
  entryNo: { sql: 'e.entryNo', type: 'text' },
  entryDate: { sql: 'e.entryDate', type: 'date' },
  sourceType: { sql: 'e.sourceType', type: 'status' },
  status: { sql: 'e.status', type: 'status' },
  invoiceFlag: { sql: 'e.invoiceFlag', type: 'status' },
  origin: { sql: 'e.origin', type: 'status' },
  description: { sql: 'e.description', type: 'text' },
  subjectName: { sql: 'e.subjectName', type: 'text' },
  reference: { sql: 'e.reference', type: 'text' },
  totalAmount: { sql: 'e.totalAmount', type: 'number' },
};

const SUMMARY_COLUMNS = [{ key: 'totalAmount', sql: 'e.totalAmount' }];

const SEARCH_COLUMNS = [
  'e.entryNo',
  'e.description',
  'e.subjectName',
  'e.reference',
];

export interface LiveEntryStatus {
  id: string;
  status: JournalStatus;
}

@Injectable()
export class JournalEntryQueryService {
  constructor(
    @InjectRepository(JournalEntryEntity)
    private readonly repo: Repository<JournalEntryEntity>,
  ) {}

  async findAll(
    query: QueryJournalEntryDto,
    branchId?: string,
    strictBranch = false,
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery(branchId, strictBranch);
    const keyword = query.search?.trim();
    if (keyword) {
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
      'e.entryDate',
      query.date_from,
      query.date_to,
      'legacy',
    );
    if (query.status && JOURNAL_STATUSES.some((s) => s === query.status)) {
      qb.andWhere('e.status = :status', { status: query.status });
    }
    applyTableSort(
      qb,
      query.sort,
      TABLE_COLUMNS,
      { sql: 'e.entryDate', direction: 'DESC' },
      'e.id',
    );
    const summaries = await applyListSummaries(qb, {
      columns: SUMMARY_COLUMNS,
      keys: parseSummaryKeys(query.summary_keys),
      page,
      pageSize,
      tieBreaker: 'e.id',
    });
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return toPaginatedResult(
      rows.map(toJournalEntryResponse),
      page,
      pageSize,
      total,
      summaries,
    );
  }

  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
    branchId?: string,
    strictBranch = false,
  ) {
    const def = resolveTableColumn(TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery(branchId, strictBranch);
    const parsed = parseFilterRecord<Record<string, string[]>>(
      filters as string,
    );
    applyTableFilters(
      qb,
      { columnFilters: parsed },
      TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  async findOne(id: string) {
    const entry = await this.repo.findOne({
      where: { id, isDeleted: false },
      relations: { lines: { account: true } },
    });
    if (!entry) throw new NotFoundException('Không tìm thấy bút toán.');
    const siblings = entry.sourceId
      ? await this.repo.find({
          where: {
            ...{ sourceType: entry.sourceType, sourceId: entry.sourceId },
            ...{ isDeleted: false, id: Not(entry.id) },
            status: In(['PENDING', 'POSTED']),
          },
          relations: { lines: { account: true } },
          order: { invoiceFlag: 'DESC' },
        })
      : [];
    return {
      ...toJournalEntryResponse(entry),
      siblings: siblings.map((s) => ({
        ...toJournalEntrySibling(s),
        lines: toJournalEntryResponse(s).lines ?? [],
      })),
    };
  }

  /** Bút toán còn sống của một chứng từ, kèm dòng (gộp hai sổ nếu có bút toán cặp); dùng cho màn chứng từ. */
  async findLiveBySource(sourceType: JournalSourceType, sourceId: string) {
    const entries = await this.repo.find({
      where: {
        sourceType,
        sourceId,
        isDeleted: false,
        status: In(['PENDING', 'POSTED']),
      },
      relations: { lines: { account: true } },
      order: { invoiceFlag: 'DESC', createdAt: 'ASC' },
    });
    return toSourcePostingResponse(entries);
  }

  /** Trạng thái bút toán còn sống theo id chứng từ, một lượt cho cả trang. */
  async liveStatusBySources(
    sourceType: JournalSourceType,
    sourceIds: string[],
  ): Promise<Map<string, LiveEntryStatus>> {
    if (!sourceIds.length) return new Map();
    const rows = await this.repo.find({
      select: { id: true, sourceId: true, status: true },
      where: {
        sourceType,
        sourceId: In(sourceIds),
        isDeleted: false,
        status: In(['PENDING', 'POSTED']),
      },
    });
    // Chứng từ có hai bút toán cặp: còn cái chờ duyệt thì cả chứng từ là chờ duyệt.
    const map = new Map<string, LiveEntryStatus>();
    for (const r of rows) {
      const key = r.sourceId as string;
      const seen = map.get(key);
      if (!seen || (seen.status === 'POSTED' && r.status === 'PENDING')) {
        map.set(key, { id: r.id, status: r.status });
      }
    }
    return map;
  }

  private baseQuery(
    branchId?: string,
    strict = false,
  ): SelectQueryBuilder<JournalEntryEntity> {
    const qb = this.repo.createQueryBuilder('e').where('e.isDeleted = false');
    // Mặc định bút toán chưa gắn chi nhánh hiện ở mọi chi nhánh; lọc chặt thì chỉ lấy đúng chi nhánh.
    if (branchId) {
      qb.andWhere(
        strict
          ? ':branchId = ANY(e.branchIds)'
          : '(cardinality(e.branchIds) = 0 OR :branchId = ANY(e.branchIds))',
        { branchId },
      );
    }
    return qb;
  }

  private readFilters(query: QueryJournalEntryDto): TableFilterPayload {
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
