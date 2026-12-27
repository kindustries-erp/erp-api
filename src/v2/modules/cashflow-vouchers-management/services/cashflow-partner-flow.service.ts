import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import {
  buildPagination,
  type PaginationMeta,
} from '@/common/utils/paginated-result';
import { trailingMonths } from '@/common/utils/trailing-months.util';
import type {
  QueryCashflowPartnerDetailDto,
  QueryCashflowPartnersDto,
} from '../dto/cashflow-overview.dto';
import {
  PARTNER_FLOW_ACCOUNTS_SQL,
  PARTNER_FLOW_DETAIL_SQL,
  PARTNER_FLOW_MONTHS_SQL,
  PARTNER_FLOW_SUMMARY_SQL,
  partnerFlowPageSql,
} from '../helpers/cashflow-partner-flow.sql';
import type { CashflowFlowScope } from './cashflow-overview.service';

export interface CashflowPartnerFlowRow {
  partnerKey: string;
  /** Đối tác trong danh mục; `null` là chưa gắn. */
  partnerId: string | null;
  name: string | null;
  cashIn: number;
  cashOut: number;
  net: number;
  count: number;
  lastDate: string | null;
}

export interface CashflowPartnerMonth {
  month: string;
  cashIn: number;
  cashOut: number;
}

export interface CashflowPartnerSummary {
  partners: number;
  cashIn: number;
  cashOut: number;
  /** Tổng thu và chi của các dòng chưa gắn danh mục. */
  unlinked: number;
}

export interface CashflowPartnerFlowPage {
  items: (CashflowPartnerFlowRow & { months: CashflowPartnerMonth[] })[];
  pagination: PaginationMeta;
  summary: CashflowPartnerSummary;
  compare: CashflowPartnerSummary | null;
}

export interface CashflowPartnerDetail extends CashflowPartnerFlowRow {
  months: CashflowPartnerMonth[];
  accounts: { account: string; bank: string | null; count: number }[];
}

type MonthRow = CashflowPartnerMonth & { partnerKey: string };

const money = (value: unknown): number =>
  Math.round((Number(value) || 0) * 100) / 100;

const toRow = (r: CashflowPartnerFlowRow): CashflowPartnerFlowRow => ({
  partnerKey: r.partnerKey,
  partnerId: r.partnerId ?? null,
  name: r.name ?? null,
  cashIn: money(r.cashIn),
  cashOut: money(r.cashOut),
  net: money(r.net),
  count: Number(r.count) || 0,
  lastDate: r.lastDate ?? null,
});

const toSummary = (r?: CashflowPartnerSummary): CashflowPartnerSummary => ({
  partners: Number(r?.partners) || 0,
  cashIn: money(r?.cashIn),
  cashOut: money(r?.cashOut),
  unlinked: money(r?.unlinked),
});

const fill = (months: string[], rows: MonthRow[]): CashflowPartnerMonth[] => {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return months.map((month) => ({
    month,
    cashIn: money(byMonth.get(month)?.cashIn),
    cashOut: money(byMonth.get(month)?.cashOut),
  }));
};

/** Dòng tiền gom theo đối tượng; tổng luôn bằng thu chi ở tab Tổng quan (bỏ chuyển nội bộ). */
@Injectable()
export class CashflowPartnerFlowService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(
    q: QueryCashflowPartnersDto,
    scope: CashflowFlowScope,
  ): Promise<CashflowPartnerFlowPage> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    const tail = [scope.branchId, scope.sourceType];
    const range = [q.date_from, q.date_to, ...tail];
    const [rows, summary, compare] = await Promise.all([
      this.rows<CashflowPartnerFlowRow & { totalRows: number }>(
        partnerFlowPageSql(q.sortBy, q.sortDir),
        [
          ...range,
          escapeLike(q.search),
          q.flow ?? null,
          pageSize,
          (page - 1) * pageSize,
        ],
      ),
      this.rows<CashflowPartnerSummary>(PARTNER_FLOW_SUMMARY_SQL, range),
      q.compare_from && q.compare_to
        ? this.rows<CashflowPartnerSummary>(PARTNER_FLOW_SUMMARY_SQL, [
            q.compare_from,
            q.compare_to,
            ...tail,
          ])
        : null,
    ]);
    const months = trailingMonths(q.date_to);
    const monthRows = rows.length
      ? await this.rows<MonthRow>(PARTNER_FLOW_MONTHS_SQL, [
          `${months[0]}-01`,
          q.date_to,
          ...tail,
          rows.map((r) => r.partnerKey),
        ])
      : [];
    return {
      items: rows.map((r) => ({
        ...toRow(r),
        months: fill(
          months,
          monthRows.filter((m) => m.partnerKey === r.partnerKey),
        ),
      })),
      pagination: buildPagination(
        page,
        pageSize,
        Number(rows[0]?.totalRows) || 0,
      ),
      summary: toSummary(summary[0]),
      compare: compare ? toSummary(compare[0]) : null,
    };
  }

  async detail(
    q: QueryCashflowPartnerDetailDto,
    scope: CashflowFlowScope,
  ): Promise<CashflowPartnerDetail> {
    const tail = [scope.branchId, scope.sourceType];
    const range = [q.date_from, q.date_to, ...tail, q.partnerKey];
    const months = trailingMonths(q.date_to);
    const [[row], monthRows, accounts] = await Promise.all([
      this.rows<CashflowPartnerFlowRow>(PARTNER_FLOW_DETAIL_SQL, range),
      this.rows<MonthRow>(PARTNER_FLOW_MONTHS_SQL, [
        `${months[0]}-01`,
        q.date_to,
        ...tail,
        [q.partnerKey],
      ]),
      this.rows<CashflowPartnerDetail['accounts'][number]>(
        PARTNER_FLOW_ACCOUNTS_SQL,
        range,
      ),
    ]);
    if (!row) {
      throw new NotFoundException('Đối tượng không có giao dịch trong kỳ');
    }
    return { ...toRow(row), months: fill(months, monthRows), accounts };
  }

  private rows<T>(sql: string, params: unknown[]): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }
}

/** Từ khóa rỗng là không lọc; `%`, `_` trong từ khóa là ký tự thường. */
function escapeLike(search?: string): string | null {
  const keyword = search?.trim();
  return keyword ? keyword.replace(/[\\%_]/g, '\\$&') : null;
}
