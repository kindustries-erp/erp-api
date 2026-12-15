import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { toPaginatedResult } from '@/common/utils/paginated-result';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseFilterRecord,
  resolveTableColumn,
  TableColumnMap,
  TableDateRange,
  TableOperatorFilter,
} from '@/common/utils/table-query';
import { QueryPostingRuleDto } from '../dto/query-posting-rule.dto';
import { PostingRuleEntity } from '../entities/posting-rule.entity';
import { toPostingRuleResponse } from '../helpers/posting-rule.mapper';

const TABLE_COLUMNS: TableColumnMap = {
  scope: { sql: 'r.scope', type: 'status' },
  direction: { sql: 'r.direction', type: 'status' },
  classificationCode: { sql: 'r.classificationCode', type: 'text' },
  note: { sql: 'r.note', type: 'text' },
  isActive: { sql: 'r.isActive', type: 'status' },
};

@Injectable()
export class PostingRuleQueryService {
  constructor(
    @InjectRepository(PostingRuleEntity)
    private readonly repo: Repository<PostingRuleEntity>,
  ) {}

  async findAll(query: QueryPostingRuleDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery()
      .leftJoinAndSelect('r.lines', 'l')
      .leftJoinAndSelect('l.account', 'a');
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        ['r.classificationCode', 'r.note'],
        keyword,
        'global_search',
      );
    }
    applyTableFilters(
      qb,
      {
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
      },
      TABLE_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      query.sort,
      TABLE_COLUMNS,
      { sql: 'r.classificationCode', direction: 'ASC' },
      'r.id',
    );
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return toPaginatedResult(
      rows.map(toPostingRuleResponse),
      page,
      pageSize,
      total,
    );
  }

  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
  ) {
    const def = resolveTableColumn(TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery();
    applyTableFilters(
      qb,
      {
        columnFilters: parseFilterRecord<Record<string, string[]>>(
          filters as string,
        ),
      },
      TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  async findOne(id: string) {
    const rule = await this.repo.findOne({
      where: { id, isDeleted: false },
      relations: { lines: { account: true } },
    });
    if (!rule) throw new NotFoundException('Không tìm thấy quy tắc hạch toán.');
    return toPostingRuleResponse(rule);
  }

  private baseQuery() {
    return this.repo.createQueryBuilder('r').where('r.isDeleted = false');
  }
}
