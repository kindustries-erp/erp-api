import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { TableColumnMap } from '@/common/utils/table-query';
import {
  AbstractDebtQueryService,
  type DebtListQuery,
  type DebtListResult,
} from '@/v2/core/debts-core';
import type {
  DebtGroupBreakdownRow,
  DebtGroupCaseRow,
  DebtGroupRow,
} from '../dto/debt-group-row.dto';
import {
  buildDebtGroupBreakdownQuery,
  buildDebtGroupCasesQuery,
  buildDebtGroupQuery,
  type DebtGroupFilter,
} from '../helpers/debt-group-ledger.helper';
import {
  toDebtGroupBreakdownRow,
  toDebtGroupCaseRow,
  toDebtGroupRow,
} from '../helpers/debt-group-row.mapper';
import type { DebtDirection, DebtGroupBy } from '../helpers/debt-group.sql';
import {
  debtLedgerScope,
  type DebtGroupListQuery,
} from './debt-group-query.service';

export interface DebtGroupDetailQuery extends DebtGroupListQuery {
  direction: DebtDirection;
  groupBy: DebtGroupBy;
  groupKey: string;
}

export interface DebtGroupDetailResult extends DebtListResult<DebtGroupCaseRow> {
  extraData: { group: DebtGroupRow; breakdown: DebtGroupBreakdownRow[] };
}

const col = (sql: string, type: 'text' | 'number' | 'date') => ({ sql, type });

const COLUMNS: TableColumnMap = {
  caseCode: col('g.case_code', 'text'),
  statusName: col('g.status_name', 'text'),
  licensePlate: col('g.license_plate', 'text'),
  customerName: col('g.customer_name', 'text'),
  partyNames: col('g.party_names', 'text'),
  oldestDate: col('g.oldest_date', 'date'),
  totalAmount: col('g.total_amount', 'number'),
  paidAmount: col('g.paid_amount', 'number'),
  balanceAmount: col('g.balance_amount', 'number'),
  maxAgingDays: col('g.max_aging_days', 'number'),
};

/**
 * Chi tiết một nhóm công nợ (một xe, một khách hoặc một đối tượng) của một chiều: bảng phiếu (lọc, sắp,
 * phân trang, summaries) và `extraData { group, breakdown }`. Cùng nguồn và điều kiện với danh sách,
 * nên tổng các phiếu bằng dòng của nhóm.
 */
@Injectable()
export class DebtGroupDetailService extends AbstractDebtQueryService<
  DebtGroupCaseRow,
  ObjectLiteral
> {
  protected readonly columns = COLUMNS;
  protected readonly summaryColumns = [
    'totalAmount',
    'paidAmount',
    'balanceAmount',
  ].map((key) => ({ key, sql: COLUMNS[key].sql }));
  protected readonly searchColumns = [
    'g.case_code',
    'g.license_plate',
    'g.customer_name',
    'g.party_names',
  ];
  protected readonly defaultSort = {
    sql: 'g.oldest_date',
    direction: 'DESC' as const,
  };
  protected readonly tieBreaker = 'g.row_key';

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async findGroupCases(
    query: DebtGroupDetailQuery,
  ): Promise<DebtGroupDetailResult> {
    const scope = debtLedgerScope(query);
    const f = this.filter(query);
    const header = await buildDebtGroupQuery(this.dataSource, scope, f)
      .select('g.*')
      .getRawOne<Record<string, unknown>>();
    if (!header) {
      throw new NotFoundException('Không tìm thấy công nợ của nhóm này.');
    }
    const [page, breakdown] = await Promise.all([
      this.findPage(query as DebtGroupDetailQuery & Record<string, unknown>),
      buildDebtGroupBreakdownQuery(this.dataSource, scope, f).getRawMany<
        Record<string, unknown>
      >(),
    ]);
    return {
      ...page,
      extraData: {
        group: toDebtGroupRow(header),
        breakdown: breakdown.map(toDebtGroupBreakdownRow),
      },
    };
  }

  private filter(
    q: DebtGroupDetailQuery,
  ): DebtGroupFilter & { groupKey: string } {
    return { direction: q.direction, groupBy: q.groupBy, groupKey: q.groupKey };
  }

  protected createBaseQuery(
    query: DebtListQuery,
  ): SelectQueryBuilder<ObjectLiteral> {
    const q = query as DebtGroupDetailQuery;
    const qb = buildDebtGroupCasesQuery(
      this.dataSource,
      debtLedgerScope(q),
      this.filter(q),
    );
    if (q.scope === 'outstanding') qb.where('g.balance_amount > 0');
    return qb;
  }

  protected fetchPage(
    qb: SelectQueryBuilder<ObjectLiteral>,
    offset: number,
    limit: number,
  ): Promise<{ rows: DebtGroupCaseRow[]; total: number }> {
    return this.fetchRawPage(qb, offset, limit, toDebtGroupCaseRow);
  }
}
