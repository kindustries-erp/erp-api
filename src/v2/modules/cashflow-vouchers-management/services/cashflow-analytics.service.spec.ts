import {
  createSqlCapture,
  type SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  CashflowAnalyticsService,
  fillMonths,
  monthStart,
  todayVn,
} from './cashflow-analytics.service';
import { CashflowManagementQueryService } from './cashflow-management-query.service';

describe('CashflowAnalyticsService', () => {
  let cap: SqlCapture;
  let svc: CashflowAnalyticsService;

  beforeEach(async () => {
    cap = await createSqlCapture([CashflowVoucherManagement]);
    const query = new CashflowManagementQueryService(
      cap.dataSource.getRepository(CashflowVoucherManagement),
    );
    svc = new CashflowAnalyticsService(query);
  });

  it('dashboard: tổng thu/chi/net, đủ 6 tháng xu hướng, bỏ dòng hủy, giữ phạm vi chi nhánh', async () => {
    cap.respond((sql) => {
      if (sql.includes('"month"')) {
        return [{ month: '2026-11', cashIn: '100', cashOut: '40' }];
      }
      if (sql.includes('"sourceType"')) {
        return [
          { sourceType: 'BANK', cashIn: '100', cashOut: '40', count: '3' },
        ];
      }
      if (sql.includes('"cashIn"') && !sql.includes('GROUP BY')) {
        return [{ cashIn: '1000.5', cashOut: '400' }];
      }
      return [];
    });
    const out = await svc.getDashboardStats({
      branchId: 'b1',
      date_from: '2026-11-01',
      date_to: '2026-11-30',
    });
    expect(out).toMatchObject({
      totalCashIn: 1000.5,
      totalCashOut: 400,
      netCashFlow: 600.5,
      sourceBreakdown: [
        { sourceType: 'BANK', cashIn: 100, cashOut: 40, net: 60, count: 3 },
      ],
    });
    expect(out.cashTrend.map((t) => t.month)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    expect(out.cashTrend[5]).toEqual({
      month: '2026-11',
      cashIn: 100,
      cashOut: 40,
      net: 60,
    });
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain("<> 'CANCELLED'");
      expect(sql).toContain('"v"."is_deleted" = false');
      expect(params).toContain('b1');
    }
    const trend = cap.calls.find((c) => c.sql.includes('"month"'));
    expect(trend?.params).toEqual(
      expect.arrayContaining(['2026-06-01', '2026-11-30']),
    );
  });

  it('partner-stats: gom theo đối tác V2 rồi số TK/tên đối ứng, phân trang chuẩn v2', async () => {
    cap.respond((sql) => {
      if (sql.includes('"total"')) return [{ total: '1' }];
      return [
        {
          partnerKey: 'p-1',
          partnerId: 'p-1',
          partnerName: 'KH A',
          correspondentAccount: '1903',
          totalCredit: '500',
          totalDebit: '200',
          transactionCount: '4',
        },
      ];
    });
    const out = await svc.getPartnerStats({ page: 1, pageSize: 10 });
    expect(out.items).toEqual([
      {
        partnerKey: 'p-1',
        partnerId: 'p-1',
        partnerName: 'KH A',
        correspondentAccount: '1903',
        totalCredit: 500,
        totalDebit: 200,
        net: 300,
        transactionCount: 4,
      },
    ]);
    expect(out.pagination).toMatchObject({ page: 1, pageSize: 10, total: 1 });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toContain('COALESCE(v.partner_id::text');
  });

  it('stats: trả V2StatsResponse chuẩn và tách riêng từng tài khoản NH / sổ quỹ', async () => {
    cap.respond((sql) => {
      if (sql.includes('"invoiceStatus"')) {
        return [
          { invoiceStatus: 'PENDING', count: '2' },
          { invoiceStatus: null, count: '5' },
        ];
      }
      if (sql.includes('"sourceType"')) {
        return [
          { sourceType: 'BANK', cashIn: '300', cashOut: '100', count: '5' },
          { sourceType: 'CASH', cashIn: '50', cashOut: '20', count: '2' },
        ];
      }
      if (sql.includes('bank_account_id')) {
        return [
          { accountId: 'ba-1', cashIn: '200', cashOut: '50', count: '3' },
          { accountId: 'ba-2', cashIn: '100', cashOut: '50', count: '2' },
        ];
      }
      if (sql.includes('cash_book_id')) {
        return [{ accountId: 'cb-1', cashIn: '50', cashOut: '20', count: '2' }];
      }
      if (sql.includes('finance_bank_accounts')) {
        return [
          { id: 'ba-1', name: 'TCB 1903' },
          { id: 'ba-2', name: 'VCB 8888' },
          { id: 'cb-1', name: 'Quỹ tiền mặt' },
        ];
      }
      return [];
    });

    const out = await svc.getTabStats({});
    expect(out).toEqual({
      total: 7,
      groups: {
        sourceCount: { BANK: 5, CASH: 2 },
        sourceCashIn: { BANK: 300, CASH: 50 },
        sourceCashOut: { BANK: 100, CASH: 20 },
        bankAccountCount: { 'TCB 1903': 3, 'VCB 8888': 2 },
        bankAccountCashIn: { 'TCB 1903': 200, 'VCB 8888': 100 },
        bankAccountCashOut: { 'TCB 1903': 50, 'VCB 8888': 50 },
        cashBookCount: { 'Quỹ tiền mặt': 2 },
        cashBookCashIn: { 'Quỹ tiền mặt': 50 },
        cashBookCashOut: { 'Quỹ tiền mặt': 20 },
        invoiceStatusCount: { PENDING: 2, __BLANK__: 5 },
      },
      metrics: {
        totalCashIn: 350,
        totalCashOut: 120,
        netCashFlow: 230,
      },
    });
  });
});

describe('helpers thời gian', () => {
  it('monthStart lùi tháng qua năm, todayVn theo GMT+7', () => {
    expect(monthStart('2026-02-15', 5)).toBe('2025-09-01');
    expect(todayVn(new Date('2026-11-30T18:00:00Z'))).toBe('2026-12-01');
  });

  it('fillMonths điền 0 cho tháng trống', () => {
    const out = fillMonths('2026-03-10', new Map());
    expect(out).toHaveLength(6);
    expect(out[0]).toEqual({ month: '2025-10', cashIn: 0, cashOut: 0, net: 0 });
  });
});
