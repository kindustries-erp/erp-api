import type { DataSource } from 'typeorm';

import { closingCutoff } from '../helpers/statement-import.helper';
import type { ParsedStatementRow } from '../import/statement.types';
import { CashflowImportPreviewService } from './cashflow-import-preview.service';
import type { CashflowImportReaderService } from './cashflow-import-reader.service';
import type { CashflowStatementGapService } from './cashflow-statement-gap.service';

const row = (o: Partial<ParsedStatementRow>): ParsedStatementRow => ({
  rowNumber: 2,
  transactedAt: new Date('2026-12-01T03:00:00Z'),
  efdDate: null,
  referenceNumber: 'FT1',
  debitAmount: 0,
  creditAmount: 100,
  balance: 1100,
  seqNo: null,
  stt: null,
  description: 'A',
  correspondentName: null,
  correspondentAccount: null,
  correspondentBank: null,
  ...o,
});

function setup(opts: { system?: unknown; existing?: unknown[] } = {}) {
  const rows = [
    row({}),
    row({
      rowNumber: 3,
      referenceNumber: 'FT2',
      creditAmount: 0,
      debitAmount: 40,
      balance: 1060,
      transactedAt: new Date('2026-12-01T04:00:00Z'),
    }),
  ];
  const reader = {
    read: jest.fn().mockResolvedValue({
      account: { sourceType: 'BANK', id: 'acc' },
      files: [
        {
          fileName: 'a.xlsx',
          format: 'BIDV',
          rows,
          issues: [{ row: 9, message: 'x', severity: 'warning' }],
        },
      ],
      rows: [rows],
      emptyCount: 2,
    }),
    findExisting: jest.fn().mockResolvedValue(opts.existing ?? []),
    systemBalance: jest
      .fn()
      .mockResolvedValue(
        'system' in opts
          ? opts.system
          : { periodDate: '2026-12-01', amount: 1000 },
      ),
  };
  const manager = { name: 'đọc' };
  const dataSource = { manager, transaction: jest.fn(), query: jest.fn() };
  const gapsAfter = { status: 'COMPLETE', gaps: [] };
  const gaps = { find: jest.fn().mockResolvedValue(gapsAfter) };
  const svc = new CashflowImportPreviewService(
    dataSource as unknown as DataSource,
    reader as unknown as CashflowImportReaderService,
    gaps as unknown as CashflowStatementGapService,
  );
  return { svc, reader, dataSource, gaps, gapsAfter };
}

describe('CashflowImportPreviewService', () => {
  it('trả từng dòng, tổng và đối soát số dư; không ghi DB', async () => {
    const { svc, reader, dataSource, gaps, gapsAfter } = setup();
    const out = await svc.preview([], { bankAccountId: 'acc' });

    expect(out.files).toEqual([
      { fileName: 'a.xlsx', format: 'BIDV', rowCount: 2 },
    ]);
    expect(out.rows).toEqual([
      expect.objectContaining({
        key: 'REF_FT1',
        status: 'NEW',
        rowNumber: 2,
        transDate: '2026-12-01',
        countsInClosing: true,
        suspectOf: null,
        changes: [],
      }),
      expect.objectContaining({ key: 'REF_FT2', debitAmount: 40 }),
    ]);
    expect(out.issues).toEqual([
      { fileIndex: 0, row: 9, message: 'x', severity: 'warning' },
    ]);
    expect(out.summary).toEqual({
      newCount: 2,
      updateCount: 0,
      duplicateCount: 0,
      suspectCount: 0,
      emptyCount: 2,
      errorCount: 0,
      newCredit: 100,
      newDebit: 40,
    });
    expect(out.balanceCheck).toEqual({
      breaks: [],
      fileClosing: 1060,
      closingAt: '2026-12-01T04:00:00.000Z',
      computedClosing: 1060,
    });
    expect(reader.systemBalance).toHaveBeenCalledWith(
      { sourceType: 'BANK', id: 'acc' },
      new Date('2026-12-01T04:00:00Z'),
    );
    expect(out.gapsAfter).toBe(gapsAfter);
    expect(gaps.find).toHaveBeenCalledWith({ sourceType: 'BANK', id: 'acc' }, [
      expect.objectContaining({ key: 'REF_FT1', status: 'NEW' }),
      expect.objectContaining({ key: 'REF_FT2', status: 'NEW' }),
    ]);
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('file chỉ có ngày: số dư cuối tính hết ngày, không cắt ở 0 giờ', () => {
    expect(closingCutoff(new Date('2026-12-01T17:00:00Z'))).toEqual(
      new Date('2026-12-02T16:59:59.999Z'),
    );
    const timed = new Date('2026-12-02T01:00:00Z');
    expect(closingCutoff(timed)).toBe(timed);
  });

  it('dòng nghi trùng kèm phiếu đã có, không cộng vào số tự tính', async () => {
    const { svc } = setup({
      existing: [
        {
          voucherCode: 'BNK-9',
          source: 'MANUAL',
          transactedAt: new Date('2026-12-01T08:00:00Z'),
          debitAmount: '0',
          creditAmount: '100',
          referenceNumber: null,
          description: 'thu tay',
        },
      ],
    });
    const out = await svc.preview([], { bankAccountId: 'acc' });
    expect(out.rows[0]).toMatchObject({
      status: 'SUSPECT',
      suspectOf: {
        voucherCode: 'BNK-9',
        source: 'MANUAL',
        description: 'thu tay',
      },
    });
    expect(out.balanceCheck.computedClosing).toBe(960);
  });

  it('chưa nhập số dư đầu kỳ: không so số dư', async () => {
    const out = await setup({ system: null }).svc.preview([], {
      bankAccountId: 'acc',
    });
    expect(out.balanceCheck.computedClosing).toBeNull();
    expect(out.rows[0].countsInClosing).toBe(false);
  });
});
