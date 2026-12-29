import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import type { PeriodCompareDto } from '@/common/dto/period-compare.dto';
import { trailingMonths } from '@/common/utils/trailing-months.util';
import { CASHFLOW_PURPOSES } from '../constants/cashflow-attributes.constants';
import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import { masterBalancesSql } from '../helpers/cashflow-master.sql';
import {
  CASHFLOW_OVERVIEW_MONTHS_SQL,
  CASHFLOW_OVERVIEW_PURPOSES_SQL,
  CASHFLOW_OVERVIEW_TOP_OUT_SQL,
} from '../helpers/cashflow-overview.sql';

const TOP_OUT = 5;
const INTERNAL = 'INTERNAL_TRANSFER';

/** Phạm vi đã thu hẹp theo quyền: chi nhánh và nguồn tiền được xem. */
export interface CashflowFlowScope {
  branchId: string | null;
  sourceType: CashflowManagementSourceType | null;
}

export interface CashflowOverviewTotals {
  cashIn: number;
  cashOut: number;
  count: number;
}

export interface CashflowOverviewPurpose {
  /** `null`: chưa phân loại. */
  purpose: string | null;
  amount: number;
}

export interface CashflowOverviewAccount {
  id: string;
  sourceType: CashflowManagementSourceType;
  name: string;
  accountNumber: string | null;
  balance: number;
}

export interface CashflowOverviewTopOut {
  id: string;
  date: string;
  sourceType: CashflowManagementSourceType;
  partnerName: string | null;
  description: string | null;
  amount: number;
}

export interface CashflowOverview {
  openingBalance: number;
  closingBalance: number;
  totals: CashflowOverviewTotals;
  compare: CashflowOverviewTotals | null;
  unclassifiedCount: number;
  months: {
    month: string;
    cashIn: number;
    cashOut: number;
    /** Số dư cuối tháng (tháng cuối: tới ngày cuối kỳ). */
    balance: number;
  }[];
  purposesIn: CashflowOverviewPurpose[];
  purposesOut: CashflowOverviewPurpose[];
  accounts: CashflowOverviewAccount[];
  topOut: CashflowOverviewTopOut[];
}

interface PurposeRow {
  purpose: string | null;
  count: number;
  cashIn: number;
  cashOut: number;
}

interface MonthRow {
  month: string;
  cashIn: number;
  cashOut: number;
  net: number;
}

interface BalanceRow {
  id: string;
  name?: string | null;
  bankName?: string | null;
  bankCode?: string | null;
  accountNumber?: string | null;
  openingBalance: number;
  totalCredit: number;
  totalDebit: number;
}

const money = (value: unknown): number =>
  Math.round((Number(value) || 0) * 100) / 100;

const totalsOf = (rows: PurposeRow[]): CashflowOverviewTotals => ({
  cashIn: money(rows.reduce((s, r) => s + Number(r.cashIn), 0)),
  cashOut: money(rows.reduce((s, r) => s + Number(r.cashOut), 0)),
  count: rows.reduce((s, r) => s + Number(r.count), 0),
});

/** Tổng quan dòng tiền theo kỳ, cùng phạm vi và cách bỏ chuyển nội bộ với báo cáo B03. */
@Injectable()
export class CashflowOverviewService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async overview(
    period: PeriodCompareDto,
    scope: CashflowFlowScope,
  ): Promise<CashflowOverview> {
    const tail = [scope.branchId, scope.sourceType];
    const range = [period.date_from, period.date_to, ...tail];
    const months = trailingMonths(period.date_to);
    const [purposes, compare, monthRows, accounts, topOut] = await Promise.all([
      this.rows<PurposeRow>(CASHFLOW_OVERVIEW_PURPOSES_SQL, range),
      period.compare_from && period.compare_to
        ? this.rows<PurposeRow>(CASHFLOW_OVERVIEW_PURPOSES_SQL, [
            period.compare_from,
            period.compare_to,
            ...tail,
          ])
        : null,
      this.rows<MonthRow>(CASHFLOW_OVERVIEW_MONTHS_SQL, [
        `${months[0]}-01`,
        period.date_to,
        ...tail,
      ]),
      this.balances(period, scope),
      this.rows<CashflowOverviewTopOut>(CASHFLOW_OVERVIEW_TOP_OUT_SQL, [
        ...range,
        TOP_OUT,
      ]),
    ]);

    const external = purposes.filter((r) => r.purpose !== INTERNAL);
    const closingBalance = money(accounts.reduce((s, a) => s + a.balance, 0));
    return {
      openingBalance: money(accounts.reduce((s, a) => s + a.opening, 0)),
      closingBalance,
      totals: totalsOf(external),
      compare: compare
        ? totalsOf(compare.filter((r) => r.purpose !== INTERNAL))
        : null,
      unclassifiedCount: external
        .filter((r) => !isKnown(r.purpose))
        .reduce((s, r) => s + Number(r.count), 0),
      months: withBalances(months, monthRows, closingBalance),
      purposesIn: byPurpose(external, 'cashIn'),
      purposesOut: byPurpose(external, 'cashOut'),
      accounts: accounts
        .map(({ opening: _opening, ...account }) => account)
        .sort((a, b) => b.balance - a.balance),
      topOut: topOut.map((r) => ({ ...r, amount: money(r.amount) })),
    };
  }

  /** Số dư đầu và cuối kỳ của từng TK ngân hàng / sổ quỹ, lấy từ cùng truy vấn với danh mục. */
  private async balances(
    period: PeriodCompareDto,
    scope: CashflowFlowScope,
  ): Promise<(CashflowOverviewAccount & { opening: number })[]> {
    const kinds: CashflowManagementSourceType[] = scope.sourceType
      ? [scope.sourceType]
      : ['BANK', 'CASH'];
    const lists = await Promise.all(
      kinds.map(async (sourceType) => {
        const rows = await this.rows<BalanceRow>(
          masterBalancesSql(sourceType),
          [scope.branchId, period.date_from, period.date_to],
        );
        return rows.map((r) => ({
          id: r.id,
          sourceType,
          name: r.name || r.bankName || r.bankCode || '',
          accountNumber: r.accountNumber ?? null,
          opening: money(r.openingBalance),
          balance: money(r.openingBalance + r.totalCredit - r.totalDebit),
        }));
      }),
    );
    return lists.flat();
  }

  private rows<T>(sql: string, params: unknown[]): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }
}

const isKnown = (purpose: string | null): boolean =>
  !!purpose && (CASHFLOW_PURPOSES as string[]).includes(purpose);

/** Gộp theo mục đích, lớn trước; mã trống hoặc lạ dồn về một dòng "chưa phân loại" ở cuối. */
function byPurpose(
  rows: PurposeRow[],
  key: 'cashIn' | 'cashOut',
): CashflowOverviewPurpose[] {
  const known = rows
    .filter((r) => isKnown(r.purpose) && Number(r[key]) > 0)
    .map((r) => ({ purpose: r.purpose, amount: money(r[key]) }))
    .sort((a, b) => b.amount - a.amount);
  const rest = money(
    rows
      .filter((r) => !isKnown(r.purpose))
      .reduce((s, r) => s + Number(r[key]), 0),
  );
  return rest > 0 ? [...known, { purpose: null, amount: rest }] : known;
}

/** Số dư cuối tháng tính lùi từ số dư cuối kỳ, nên điểm cuối luôn bằng thẻ số dư. */
function withBalances(
  months: string[],
  rows: MonthRow[],
  closing: number,
): CashflowOverview['months'] {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  let balance = closing;
  return [...months]
    .reverse()
    .map((month) => {
      const row = byMonth.get(month);
      const point = {
        month,
        cashIn: money(row?.cashIn),
        cashOut: money(row?.cashOut),
        balance: money(balance),
      };
      balance -= Number(row?.net) || 0;
      return point;
    })
    .reverse();
}
