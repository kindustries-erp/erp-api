import { Injectable } from '@nestjs/common';

import {
  buildPagination,
  type PaginationMeta,
} from '@/common/utils/paginated-result';
import type { CashflowManagementRow } from '../dto/cashflow-management-response.dto';
import { toCashflowManagementRow } from '../helpers/cashflow-management.mapper';
import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  CashflowManagementQueryService,
  type CashflowManagementListQuery,
} from './cashflow-management-query.service';

const LIVE = `v.status <> 'CANCELLED'`;
const IN = `CASE WHEN ${LIVE} THEN v.credit_amount ELSE 0 END`;
const OUT = `CASE WHEN ${LIVE} THEN v.debit_amount ELSE 0 END`;
/** Khóa gom đối tác: đối tác chuẩn V2, nếu chưa gán thì số TK rồi tên đối ứng trên sao kê. */
const PARTNER_KEY = `COALESCE(v.partner_id::text, NULLIF(v.correspondent_account, ''), NULLIF(v.correspondent_name, ''), '__BLANK__')`;
const TREND_MONTHS = 6;
const TOP_N = 10;

const num = (v: unknown): number => Number(v ?? 0) || 0;

/** Dòng raw có tổng thu/chi. */
type FlowRaw = { cashIn?: unknown; cashOut?: unknown };

export interface CashflowFlowTotals {
  cashIn: number;
  cashOut: number;
  net: number;
}

export interface CashflowV2StatsResponse {
  total: number | null;
  groups: Record<string, Record<string, number>>;
  metrics: Record<string, number>;
}

export interface CashflowDashboardStats {
  totalCashIn: number;
  totalCashOut: number;
  netCashFlow: number;
  /** 6 tháng gần nhất tính tới `date_to` (hoặc hôm nay), cùng bộ lọc trừ khoảng ngày. */
  cashTrend: Array<CashflowFlowTotals & { month: string }>;
  sourceBreakdown: Array<
    CashflowFlowTotals & { sourceType: string; count: number }
  >;
  classificationBreakdown: Array<
    CashflowFlowTotals & { classification: string | null }
  >;
  topCashIn: CashflowManagementRow[];
  topCashOut: CashflowManagementRow[];
}

export interface CashflowPartnerStatRow {
  partnerKey: string;
  partnerId: string | null;
  partnerName: string | null;
  correspondentAccount: string | null;
  totalCredit: number;
  totalDebit: number;
  net: number;
  transactionCount: number;
}

/** YYYY-MM-01 của tháng lùi `back` tháng so với `anchor` (YYYY-MM-DD). */
export function monthStart(anchor: string, back: number): string {
  const [y, m] = anchor.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return d.toISOString().slice(0, 10);
}

/** Ngày hôm nay theo giờ VN (YYYY-MM-DD). */
export function todayVn(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Thống kê dòng tiền v2: tổng thu/chi kỳ, xu hướng 6 tháng, cơ cấu, top giao dịch, gom theo đối tác. Bỏ dòng đã hủy. */
@Injectable()
export class CashflowAnalyticsService {
  constructor(private readonly query: CashflowManagementQueryService) {}

  /** Số liệu chip tab theo khung chuẩn `V2StatsResponse` (tách riêng từng tài khoản NH và sổ quỹ). */
  async getTabStats(
    q: CashflowManagementListQuery,
  ): Promise<CashflowV2StatsResponse> {
    const scoped = () => this.query.createScopedQuery(q);
    type SourceRow = FlowRaw & { sourceType: string; count: unknown };
    type AccountRow = FlowRaw & { accountId: string; count: unknown };

    type StatusRow = { invoiceStatus: string | null; count: unknown };
    const [sources, bankRows, cashRows, statusRows]: [
      SourceRow[],
      AccountRow[],
      AccountRow[],
      StatusRow[],
    ] = await Promise.all([
      scoped()
        .select('v.source_type', 'sourceType')
        .addSelect(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .addSelect('COUNT(*)', 'count')
        .groupBy('v.source_type')
        .getRawMany(),
      scoped()
        .andWhere("v.source_type = 'BANK' AND v.bank_account_id IS NOT NULL")
        .select('v.bank_account_id', 'accountId')
        .addSelect(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .addSelect('COUNT(*)', 'count')
        .groupBy('v.bank_account_id')
        .getRawMany(),
      scoped()
        .andWhere("v.source_type = 'CASH' AND v.cash_book_id IS NOT NULL")
        .select('v.cash_book_id', 'accountId')
        .addSelect(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .addSelect('COUNT(*)', 'count')
        .groupBy('v.cash_book_id')
        .getRawMany(),
      scoped()
        .select('v.invoice_status', 'invoiceStatus')
        .addSelect('COUNT(*)', 'count')
        .groupBy('v.invoice_status')
        .getRawMany(),
    ]);

    const names = await this.query.resolveAccountNames([
      ...bankRows.map((r) => r.accountId),
      ...cashRows.map((r) => r.accountId),
    ]);

    const sourceCount: Record<string, number> = {};
    const sourceCashIn: Record<string, number> = {};
    const sourceCashOut: Record<string, number> = {};
    let total = 0;
    let totalCashIn = 0;
    let totalCashOut = 0;

    for (const r of sources) {
      const count = num(r.count);
      const cashIn = num(r.cashIn);
      const cashOut = num(r.cashOut);
      sourceCount[r.sourceType] = count;
      sourceCashIn[r.sourceType] = cashIn;
      sourceCashOut[r.sourceType] = cashOut;
      total += count;
      totalCashIn += cashIn;
      totalCashOut += cashOut;
    }

    const packAccounts = (rows: AccountRow[]) => {
      const count: Record<string, number> = {};
      const cashIn: Record<string, number> = {};
      const cashOut: Record<string, number> = {};
      for (const r of rows) {
        const label = names.get(r.accountId) ?? r.accountId;
        count[label] = (count[label] ?? 0) + num(r.count);
        cashIn[label] = (cashIn[label] ?? 0) + num(r.cashIn);
        cashOut[label] = (cashOut[label] ?? 0) + num(r.cashOut);
      }
      return { count, cashIn, cashOut };
    };

    const bank = packAccounts(bankRows);
    const cash = packAccounts(cashRows);

    return {
      total,
      groups: {
        sourceCount,
        sourceCashIn,
        sourceCashOut,
        bankAccountCount: bank.count,
        bankAccountCashIn: bank.cashIn,
        bankAccountCashOut: bank.cashOut,
        cashBookCount: cash.count,
        cashBookCashIn: cash.cashIn,
        cashBookCashOut: cash.cashOut,
        // Chip Có / Không / Chưa có HĐ; chưa khai là `__BLANK__` như lọc cột.
        invoiceStatusCount: Object.fromEntries(
          statusRows.map((r) => [r.invoiceStatus ?? '__BLANK__', num(r.count)]),
        ),
      },
      metrics: {
        totalCashIn,
        totalCashOut,
        netCashFlow: totalCashIn - totalCashOut,
      },
    };
  }

  async getDashboardStats(
    q: CashflowManagementListQuery,
  ): Promise<CashflowDashboardStats> {
    const scoped = () => this.query.createScopedQuery(q);
    const anchor = q.date_to || todayVn();
    const trendQb = this.query.createScopedQuery({
      ...q,
      date_from: monthStart(anchor, TREND_MONTHS - 1),
      date_to: anchor,
    });

    const [totals, trend, sources, classes, topIn, topOut] = await Promise.all([
      scoped()
        .select(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .getRawOne(),
      trendQb
        .select(`to_char(v.trans_date, 'YYYY-MM')`, 'month')
        .addSelect(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .groupBy('1')
        .orderBy('1')
        .getRawMany(),
      scoped()
        .select('v.source_type', 'sourceType')
        .addSelect(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .addSelect('COUNT(*)', 'count')
        .groupBy('v.source_type')
        .getRawMany(),
      scoped()
        .select('v.cashflow_classification', 'classification')
        .addSelect(`SUM(${IN})`, 'cashIn')
        .addSelect(`SUM(${OUT})`, 'cashOut')
        .groupBy('v.cashflow_classification')
        .getRawMany(),
      scoped()
        .andWhere(`${LIVE} AND v.credit_amount > 0`)
        .orderBy('v.credit_amount', 'DESC')
        .take(TOP_N)
        .getMany(),
      scoped()
        .andWhere(`${LIVE} AND v.debit_amount > 0`)
        .orderBy('v.debit_amount', 'DESC')
        .take(TOP_N)
        .getMany(),
    ]);

    const flow = (r: FlowRaw) => {
      const cashIn = num(r.cashIn);
      const cashOut = num(r.cashOut);
      return { cashIn, cashOut, net: cashIn - cashOut };
    };
    const totalFlow = flow(totals ?? {});
    const toRows = (list: CashflowVoucherManagement[]) =>
      this.query.withAccountNames(list.map((e) => toCashflowManagementRow(e)));

    return {
      totalCashIn: totalFlow.cashIn,
      totalCashOut: totalFlow.cashOut,
      netCashFlow: totalFlow.net,
      cashTrend: fillMonths(
        anchor,
        new Map(
          trend.map((r: FlowRaw & { month: string }) => [r.month, flow(r)]),
        ),
      ),
      sourceBreakdown: sources.map(
        (r: FlowRaw & { sourceType: string; count: unknown }) => ({
          sourceType: r.sourceType,
          count: num(r.count),
          ...flow(r),
        }),
      ),
      classificationBreakdown: classes.map(
        (r: FlowRaw & { classification: string | null }) => ({
          classification: r.classification ?? null,
          ...flow(r),
        }),
      ),
      topCashIn: await toRows(topIn),
      topCashOut: await toRows(topOut),
    };
  }

  /** Gom dòng tiền theo đối tác (V2 nếu đã gán, nếu không theo số TK / tên đối ứng), sắp theo tổng phát sinh. */
  async getPartnerStats(
    q: CashflowManagementListQuery,
  ): Promise<{ items: CashflowPartnerStatRow[]; pagination: PaginationMeta }> {
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const pageSize = Math.max(
      1,
      Math.min(200, Math.floor(Number(q.pageSize)) || 20),
    );
    const grouped = () =>
      this.query
        .createScopedQuery(q)
        .andWhere(LIVE)
        .select(PARTNER_KEY, 'partnerKey')
        .groupBy(PARTNER_KEY);

    const [countRow, rows] = await Promise.all([
      this.query
        .createScopedQuery(q)
        .andWhere(LIVE)
        .select(`COUNT(DISTINCT ${PARTNER_KEY})`, 'total')
        .getRawOne(),
      grouped()
        .addSelect('MAX(v.partner_id::text)', 'partnerId')
        .addSelect(
          'MAX(COALESCE(v.partner_name, v.correspondent_name))',
          'partnerName',
        )
        .addSelect('MAX(v.correspondent_account)', 'correspondentAccount')
        .addSelect('SUM(v.credit_amount)', 'totalCredit')
        .addSelect('SUM(v.debit_amount)', 'totalDebit')
        .addSelect('COUNT(*)', 'transactionCount')
        .orderBy('SUM(v.credit_amount + v.debit_amount)', 'DESC')
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany(),
    ]);

    return {
      items: rows.map(
        (r: Record<string, unknown>): CashflowPartnerStatRow => ({
          partnerKey: String(r.partnerKey),
          partnerId: (r.partnerId as string) ?? null,
          partnerName: (r.partnerName as string) ?? null,
          correspondentAccount: (r.correspondentAccount as string) ?? null,
          totalCredit: num(r.totalCredit),
          totalDebit: num(r.totalDebit),
          net: num(r.totalCredit) - num(r.totalDebit),
          transactionCount: num(r.transactionCount),
        }),
      ),
      pagination: buildPagination(page, pageSize, num(countRow?.total)),
    };
  }
}

/** Đủ 6 tháng liên tiếp tới tháng của `anchor`; tháng không có giao dịch trả 0. */
export function fillMonths(
  anchor: string,
  byMonth: Map<string, CashflowFlowTotals>,
): Array<CashflowFlowTotals & { month: string }> {
  return Array.from({ length: TREND_MONTHS }, (_, i) => {
    const month = monthStart(anchor, TREND_MONTHS - 1 - i).slice(0, 7);
    return {
      month,
      ...(byMonth.get(month) ?? { cashIn: 0, cashOut: 0, net: 0 }),
    };
  });
}
