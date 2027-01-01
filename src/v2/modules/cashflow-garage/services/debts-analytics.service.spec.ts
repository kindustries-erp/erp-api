import { BadRequestException } from '@nestjs/common';
import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { GARAGE_DEBT_BASELINE_DATE } from '../helpers/garage-debt-sql.helper';
import {
  mergeMonthlyCash,
  mergeMonthlyDebts,
} from '../helpers/ledger-analytics.helper';
import { DebtsAnalyticsService } from './debts-analytics.service';

describe('DebtsAnalyticsService (đọc sổ nợ)', () => {
  let cap: SqlCapture;
  let service: DebtsAnalyticsService;

  beforeEach(async () => {
    cap = await createSqlCapture();
    service = new DebtsAnalyticsService(cap.dataSource);
  });

  it('6 truy vấn đều đọc debts_garage, không đọc kgara_*, lọc chi nhánh bằng tham số, kẹp mốc', async () => {
    await service.getAnalytics({ branchId: 'b1', dateFrom: '2020-01-01' });

    expect(cap.calls).toHaveLength(6);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('FROM "debts_garage" "d"');
      expect(sql).not.toContain('kgara_');
      expect(sql).toContain("d.status <> 'VOID'");
      expect(sql).toContain('d.excluded = false');
      expect(sql).not.toContain("'b1'");
      expect(params).toEqual(
        expect.arrayContaining(['b1', GARAGE_DEBT_BASELINE_DATE]),
      );
      expect(params).not.toContain('2020-01-01');
    }
    const dirs = cap.calls.map((c) =>
      c.params.find((p) => p === 'RECEIVABLE' || p === 'PAYABLE'),
    );
    expect(dirs.filter((d) => d === 'RECEIVABLE')).toHaveLength(3);
    expect(dirs.filter((d) => d === 'PAYABLE')).toHaveLength(3);
  });

  it('dateTo cắt về ngày; ngày sai định dạng thì 400', async () => {
    await service.getAnalytics({
      dateFrom: '2026-10-01',
      dateTo: '2026-10-31',
    });
    for (const { params } of cap.calls) {
      expect(params).toEqual(
        expect.arrayContaining(['2026-10-01', '2026-10-31']),
      );
    }
    await expect(
      service.getAnalytics({ dateTo: '31/10/2026' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('top mặc định gộp theo xe; groupBy=customer gộp theo (tài khoản, mã khách)', async () => {
    await service.getAnalytics({});
    const tops = cap.calls.filter((c) => /LIMIT 5$/.test(c.sql));
    expect(tops).toHaveLength(2);
    for (const t of tops) {
      expect(t.sql).toContain(
        "GROUP BY COALESCE(NULLIF(UPPER(TRIM(d.license_plate)), '')",
      );
      expect(t.sql).toContain('g.balance_amount > 0');
    }

    cap.calls.length = 0;
    await service.getAnalytics({ groupBy: 'customer' });
    const byCustomer = cap.calls.filter((c) => /LIMIT 5$/.test(c.sql));
    for (const t of byCustomer) {
      expect(t.sql).toContain(
        "GROUP BY COALESCE(cg.account_key, '') || '|' ||",
      );
    }
  });

  it('ghép tổng, tuổi nợ, top: còn nợ khớp, quá hạn = >30 ngày, mã khách bỏ tiền tố tài khoản', async () => {
    cap.respond((sql, params) => {
      const rec = params.includes('RECEIVABLE');
      if (/LIMIT 5$/.test(sql))
        return [
          {
            group_by: 'customer',
            group_key: rec ? 'OJ|KH1' : 'MAIN|KH2',
            group_label: 'An',
            account_key: rec ? 'OJ' : 'MAIN',
            balance_amount: '300',
            aging_31_60: '100',
            aging_over_90: '50',
            case_count: 2,
          },
        ];
      if (sql.includes('"month"'))
        return [
          {
            month: '2026-08',
            total: rec ? '1000' : '800',
            paid: rec ? '500' : '200',
            remaining: rec ? '500' : '600',
            case_count: rec ? 4 : 3,
            ...(rec
              ? { left_customer: '450', left_insurer: '50' }
              : {
                  left_parts: '300',
                  left_outsource: '200',
                  left_commission: '100',
                  left_unclassified: '30',
                }),
          },
        ];
      return [
        {
          total: rec ? '1000' : '800',
          paid: rec ? '400' : '200',
          remaining: rec ? '600' : '600',
          aging_0_30: rec ? '600' : '600',
          due_week: '100',
        },
      ];
    });

    const res = await service.getAnalytics({ groupBy: 'customer' });

    expect(res.summary).toMatchObject({
      totalReceivable: 1000,
      remainingReceivable: 600,
      remainingPayable: 600,
      netBalance: 0,
      collectionRate: 40,
    });
    expect(res.cashTrend).toEqual([
      { label: '2026-08', cashIn: 500, cashOut: 200, netCash: 300 },
    ]);
    expect(res.months).toEqual([
      {
        month: '2026-08',
        receivable: {
          total: 1000,
          paid: 500,
          remaining: 500,
          caseCount: 4,
          remainingBy: { customer: 450, insurer: 50 },
        },
        payable: {
          total: 800,
          paid: 200,
          remaining: 600,
          caseCount: 3,
          remainingBy: {
            parts: 300,
            outsource: 200,
            commission: 100,
            unclassified: 30,
          },
        },
      },
    ]);
    expect(res.topReceivableCustomers[0]).toMatchObject({
      groupBy: 'customer',
      groupKey: 'OJ|KH1',
      accountKey: 'OJ',
      partnerCode: 'KH1',
      overdueAmount: 150,
      caseCount: 2,
    });
    expect(res.topPayableSuppliers[0].partnerCode).toBe('KH2');
  });
});

describe('ledgerMonthlyQuery', () => {
  it('tách phần còn nợ theo bên của đúng chiều, NCC tách theo party_key', async () => {
    const cap = await createSqlCapture();
    await new DebtsAnalyticsService(cap.dataSource).getAnalytics({});
    const [rec, pay] = ['RECEIVABLE', 'PAYABLE'].map(
      (dir) =>
        cap.calls.find(
          (c) => c.sql.includes('"month"') && c.params.includes(dir),
        )!.sql,
    );
    expect(rec).toContain("d.party_type = 'INSURER'");
    expect(rec).not.toContain('left_parts');
    expect(pay).toContain("d.party_type = 'SUPPLIER' AND d.party_key = ''");
    expect(pay).toContain("d.party_type = 'SUPPLIER' AND d.party_key <> ''");
    expect(pay).toContain("d.party_type LIKE 'COMMISSION%'");
    expect(pay).toContain("d.party_code = 'NCC_CHUA_XAC_DINH'");
  });
});

describe('mergeMonthlyDebts', () => {
  it('sắp tăng dần; tháng chỉ có một chiều thì chiều kia = 0', () => {
    const zero = { total: 0, paid: 0, remaining: 0, caseCount: 0 };
    const noReceivable = { customer: 0, insurer: 0 };
    const noPayable = {
      parts: 0,
      outsource: 0,
      commission: 0,
      unclassified: 0,
    };
    const row = { total: '9', paid: '4', remaining: '5', case_count: 2 };
    const amounts = { total: 9, paid: 4, remaining: 5, caseCount: 2 };
    expect(
      mergeMonthlyDebts(
        [{ month: '2026-09', ...row, left_customer: '5' }],
        [{ month: '2026-08', ...row, left_parts: '5' }],
      ),
    ).toEqual([
      {
        month: '2026-08',
        receivable: { ...zero, remainingBy: noReceivable },
        payable: { ...amounts, remainingBy: { ...noPayable, parts: 5 } },
      },
      {
        month: '2026-09',
        receivable: {
          ...amounts,
          remainingBy: { ...noReceivable, customer: 5 },
        },
        payable: { ...zero, remainingBy: noPayable },
      },
    ]);
  });
});

describe('mergeMonthlyCash', () => {
  it('ghép theo tháng, tháng chỉ có một chiều thì chiều kia = 0, sắp tăng dần', () => {
    expect(
      mergeMonthlyCash(
        [
          { month: '2026-09', paid: '5' },
          { month: '2026-07', paid: '1' },
        ],
        [
          { month: '2026-08', paid: '2' },
          { month: '2026-09', paid: '3' },
        ],
      ),
    ).toEqual([
      { month: '2026-07', cash_in: '1', cash_out: 0 },
      { month: '2026-08', cash_in: 0, cash_out: '2' },
      { month: '2026-09', cash_in: '5', cash_out: '3' },
    ]);
  });
});
