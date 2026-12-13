import type { DataSource } from 'typeorm';

import type { BankStatementsExportJobsService } from '@/v2/modules/export-jobs-bank-statements';

import { buildStatementExcel } from '../legacy/legacy-statement-excel';
import {
  CashflowManagementExportService,
  exportFileName,
  mergeInvoiceDetails,
  parseSelectedColumns,
} from './cashflow-management-export.service';
import type { CashflowManagementQueryService } from './cashflow-management-query.service';

jest.mock('../legacy/legacy-statement-excel', () => ({
  buildStatementExcel: jest.fn().mockResolvedValue(Buffer.from('xlsx')),
}));

const AT = new Date('2026-12-10T02:07:00Z');

describe('parseSelectedColumns', () => {
  it('nhận mảng, JSON hoặc chuỗi phân tách dấu phẩy', () => {
    expect(parseSelectedColumns(['a'])).toEqual(['a']);
    expect(parseSelectedColumns('["a","b"]')).toEqual(['a', 'b']);
    expect(parseSelectedColumns('a, b,')).toEqual(['a', 'b']);
    expect(parseSelectedColumns(undefined)).toBeUndefined();
  });
});

describe('mergeInvoiceDetails', () => {
  const item = (tx: string, inv: string, amount: number, date?: string) => ({
    bankTransactionId: tx,
    invoiceId: inv,
    invoiceNo: inv,
    netOffAmount: amount,
    invoiceDate: date,
  });

  it('chỉ link: giữ nguyên và sắp theo ngày hóa đơn', () => {
    const out = mergeInvoiceDetails(
      [],
      [item('t', 'b', 0, '2026-11-02'), item('t', 'a', 0, '2026-11-01')],
    );
    expect(out.map((i) => i.invoiceId)).toEqual(['a', 'b']);
  });

  it('chỉ cấn trừ: không đổi', () => {
    const netOff = [item('t', 'a', 5)];
    expect(mergeInvoiceDetails(netOff, [])).toEqual(netOff);
  });

  it('cả hai nguồn cho cùng HĐ và dòng: chỉ giữ dòng cấn trừ; khác dòng tiền thì giữ cả hai', () => {
    const out = mergeInvoiceDetails(
      [item('t1', 'a', 5)],
      [item('t1', 'a', 0), item('t2', 'a', 0)],
    );
    expect(out).toHaveLength(2);
    expect(out.find((i) => i.bankTransactionId === 't1')?.netOffAmount).toBe(5);
    expect(out.find((i) => i.bankTransactionId === 't2')?.netOffAmount).toBe(0);
  });
});

describe('exportFileName', () => {
  it('đặt tên như V1', () => {
    expect(exportFileName('BANK', '8680073168', AT)).toMatch(
      /^Sao_ke_8680073168_\d{8}_\d{4}\.xlsx$/,
    );
    expect(exportFileName('BANK', null, AT)).toMatch(
      /^Sao_ke_tat_ca_tai_khoan_/,
    );
    expect(exportFileName('CASH', 'Quỹ ĐT', AT)).toMatch(/^So_quy_Quỹ_ĐT_/);
    expect(exportFileName('CASH', null, AT)).toMatch(/^So_quy_tat_ca_/);
  });
});

describe('CashflowManagementExportService', () => {
  function setup() {
    const rows = [
      {
        id: 'r1',
        transactedAt: AT,
        bankAccountId: 'acc',
        cashBookId: null,
        debitAmount: '0',
        creditAmount: '10',
        branchIds: ['b1'],
      },
    ];
    const qb = {
      take: jest.fn(() => qb),
      getMany: jest.fn().mockResolvedValue(rows),
    };
    const query = { createScopedQuery: jest.fn(() => qb) };
    const dataSource = {
      query: jest.fn((sql: string) => {
        if (
          sql.includes(
            'account_number AS "accountNumber" FROM erp_bank_accounts',
          )
        ) {
          return Promise.resolve([{ accountNumber: '8680073168' }]);
        }
        if (sql.includes('"cashBookName"')) {
          return Promise.resolve([
            {
              id: 'r1',
              bankCode: 'BIDV',
              accountNumber: '8680073168',
              partnerName: 'CTY A',
              branchNames: 'CN1',
            },
          ]);
        }
        if (sql.includes('cashflow_invoice_links')) {
          return Promise.resolve([
            {
              bankTransactionId: 'r1',
              netOffAmount: 0,
              invoiceId: 'i1',
              invoiceNo: '1',
            },
            {
              bankTransactionId: 'r1',
              netOffAmount: 0,
              invoiceId: 'i2',
              invoiceNo: '2',
            },
          ]);
        }
        return Promise.resolve([
          {
            bankTransactionId: 'r1',
            netOffAmount: 10,
            invoiceId: 'i1',
            invoiceNo: '1',
          },
        ]);
      }),
    };
    let producer: ((p: jest.Mock) => Promise<Buffer>) | undefined;
    const jobs = {
      startBackgroundExport: jest.fn((input: { producer: typeof producer }) => {
        producer = input.producer;
        return { jobId: 'j1', message: 'ok' };
      }),
    };
    const svc = new CashflowManagementExportService(
      dataSource as unknown as DataSource,
      query as unknown as CashflowManagementQueryService,
      jobs as unknown as BankStatementsExportJobsService,
    );
    return { svc, jobs, query, run: (p: jest.Mock) => producer!(p) };
  }

  it('khởi động job: tên file theo tài khoản, fingerprint gồm phạm vi + cột đã sắp xếp', async () => {
    const { svc, jobs } = setup();
    const scoped = {
      sourceType: 'BANK',
      bankAccountId: 'acc',
      branchId: 'b1',
      date_from: '2026-11-01',
    };
    await expect(svc.start('u1', scoped, ['z', 'a'])).resolves.toEqual({
      jobId: 'j1',
      message: 'ok',
    });
    const input = jobs.startBackgroundExport.mock
      .calls[0][0] as unknown as Record<string, unknown>;
    expect(input).toMatchObject({
      userId: 'u1',
      dateFrom: '2026-11-01',
      totalUnits: 100,
    });
    expect(input.fileName).toMatch(/^Sao_ke_8680073168_/);
    expect(JSON.parse(input.fingerprint as string)).toMatchObject({
      v: 'v2',
      branchId: 'b1',
      selectedColumns: ['a', 'z'],
    });
  });

  it('producer: lấy dòng v2 theo phạm vi, ghép tài khoản/đối tác/chi nhánh, cấn trừ, dựng file', async () => {
    const { svc, query, run } = setup();
    const scoped = { sourceType: 'BANK' };
    await svc.start('u1', scoped, 'a,b');
    const progress = jest.fn();
    await expect(run(progress)).resolves.toEqual(Buffer.from('xlsx'));
    expect(query.createScopedQuery).toHaveBeenCalledWith(scoped);
    expect(buildStatementExcel).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: 'BANK',
        selectedColumns: ['a', 'b'],
        // HĐ i1 có cả cấn trừ lẫn link: giữ dòng cấn trừ; i2 chỉ link: thêm với số tiền 0.
        netOffDetails: [
          expect.objectContaining({ invoiceId: 'i1', netOffAmount: 10 }),
          expect.objectContaining({ invoiceId: 'i2', netOffAmount: 0 }),
        ],
        rows: [
          expect.objectContaining({
            id: 'r1',
            transDate: AT,
            bankAccount: {
              id: 'acc',
              bankCode: 'BIDV',
              accountNumber: '8680073168',
            },
            partner: { name: 'CTY A' },
            branchNames: 'CN1',
          }),
        ],
      }),
    );
    expect(progress).toHaveBeenLastCalledWith(100, 100, 'Tạo file hoàn tất!');
  });
});
