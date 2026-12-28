import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { parseStatementFiles } from '../helpers/statement-parsers';
import type {
  ParsedStatementRow,
  StatementIssue,
} from '../import/statement.types';
import { CashflowImportService } from './cashflow-import.service';
import { CashflowImportReaderService } from './cashflow-import-reader.service';
import type { ManagementVoucherCodeService } from './management-voucher-code.service';

jest.mock('../helpers/statement-parsers', () => ({
  parseStatementFiles: jest.fn(),
}));
const parse = parseStatementFiles as jest.MockedFunction<
  typeof parseStatementFiles
>;

const ACC = '11111111-1111-4111-8111-111111111111';
const BRANCH = '22222222-2222-4222-8222-222222222222';
const file = { originalname: 'bidv.xlsx', buffer: Buffer.from('') };

const row = (o: Partial<ParsedStatementRow> = {}): ParsedStatementRow => ({
  transactedAt: new Date('2026-12-01T03:00:00Z'),
  efdDate: null,
  referenceNumber: null,
  debitAmount: 0,
  creditAmount: 100,
  balance: null,
  seqNo: null,
  stt: null,
  description: 'A',
  correspondentName: 'CTY A',
  correspondentAccount: null,
  correspondentBank: null,
  ...o,
});

/** Kết quả đọc file: mỗi tham số là các dòng của một file. */
const files = (...all: ParsedStatementRow[][]) =>
  all.map((rows, i) => ({
    fileName: `f${i + 1}.xlsx`,
    format: 'BIDV' as const,
    rows,
    issues: [] as StatementIssue[],
  }));

function setup(
  opts: {
    account?: boolean;
    existing?: Record<string, unknown>[];
    batch?: { id: string; inScope: boolean }[];
    usage?: Record<string, number>;
    onlyUpdated?: boolean;
  } = {},
) {
  const saved: Record<string, unknown>[] = [];
  const batches: Record<string, unknown>[] = [];
  const repo = {
    create: jest.fn((x: Record<string, unknown>) => ({
      id: `new-${saved.length + Math.random()}`,
      ...x,
    })),
    save: jest.fn((xs: Record<string, unknown>[]) => {
      saved.push(...xs);
      return Promise.resolve(xs);
    }),
    insert: jest.fn((x: Record<string, unknown>) => {
      batches.push(x);
      return Promise.resolve();
    }),
    createQueryBuilder: jest.fn(() => {
      const qb = {
        where: () => qb,
        andWhere: () => qb,
        orderBy: () => qb,
        addOrderBy: () => qb,
        getMany: () => Promise.resolve(opts.existing ?? []),
      };
      return qb;
    }),
  };
  const manager = {
    getRepository: jest.fn(() => repo),
    query: jest.fn((sql: string) => {
      if (sql.includes('import_batch_id = $1'))
        return Promise.resolve(opts.batch ?? []);
      if (sql.includes('"onlyUpdated"'))
        return Promise.resolve([{ onlyUpdated: !!opts.onlyUpdated }]);
      if (sql.includes('"invoiceLinks"'))
        return Promise.resolve([
          { invoiceLinks: 0, netOffs: 0, garageVouchers: 0, ...opts.usage },
        ]);
      if (sql.includes('branches_management'))
        return Promise.resolve([{ id: BRANCH }]);
      return Promise.resolve([]);
    }),
  };
  const dataSource = {
    query: jest.fn(() =>
      Promise.resolve(
        opts.account === false
          ? []
          : [{ bankCode: 'bidv', accountNumber: '123' }],
      ),
    ),
    transaction: jest.fn((fn: (m: unknown) => unknown) =>
      Promise.resolve(fn(manager)),
    ),
  };
  let seq = 0;
  const codes = {
    lockSeries: jest.fn(() => Promise.resolve()),
    next: jest.fn(() =>
      Promise.resolve(`BNK-20261201-${String(++seq).padStart(4, '0')}`),
    ),
  };
  const svc = new CashflowImportService(
    dataSource as unknown as DataSource,
    codes as unknown as ManagementVoucherCodeService,
    new CashflowImportReaderService(dataSource as unknown as DataSource),
  );
  return { svc, saved, batches, manager, codes, dataSource };
}

describe('CashflowImportService.import', () => {
  beforeEach(() => parse.mockReset());

  it.each([
    ['không có file', [], { bankAccountId: ACC }],
    ['quá 5 file', Array(6).fill(file), { bankAccountId: ACC }],
    ['thiếu tài khoản và sổ quỹ', [file], {}],
    [
      'có cả tài khoản và sổ quỹ',
      [file],
      { bankAccountId: ACC, cashBookId: ACC },
    ],
  ])('chặn %s', async (_n, input, target) => {
    const { svc } = setup();
    await expect(svc.import(input, target)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('tài khoản không tồn tại thì 400', async () => {
    const { svc } = setup({ account: false });
    await expect(svc.import([file], { bankAccountId: ACC })).rejects.toThrow(
      'không tồn tại',
    );
  });

  it('dòng mới: cấp mã, gắn lô + chi nhánh; dòng giống hệt trong file vẫn giữ, đánh khóa #n', async () => {
    parse.mockResolvedValue(
      files([
        row({ rowNumber: 2 }),
        row({ rowNumber: 3 }),
        row({ referenceNumber: 'FT9', creditAmount: 0, debitAmount: 50 }),
        row({ creditAmount: 0 }),
      ]),
    );
    const { svc, saved, batches, manager, codes, dataSource } = setup();
    const res = await svc.import(
      [file],
      { bankAccountId: ACC, branchId: BRANCH },
      'u1',
    );

    // Khóa dãy số trước khóa tài khoản, nếu không sẽ khóa chéo với lệnh nhập tay
    expect(codes.lockSeries).toHaveBeenCalledWith(manager, 'BANK');
    expect(codes.lockSeries.mock.invocationCallOrder[0]).toBeLessThan(
      manager.query.mock.invocationCallOrder[0],
    );

    expect(parse).toHaveBeenCalledWith(
      [file],
      expect.objectContaining({
        bankCode: 'BIDV',
        expectedAccountNumber: '123',
      }),
    );
    expect(res).toMatchObject({
      success: true,
      count: 3,
      updatedCount: 0,
      skippedCount: 1,
    });
    expect(saved.map((s) => s.dedupeKey)).toEqual([
      expect.stringMatching(/^2026-12-01T.*_0_100_/),
      expect.stringMatching(/_0_100_.*#1$/),
      'REF_FT9',
    ]);
    expect(saved[0]).toMatchObject({
      voucherCode: 'BNK-20261201-0001',
      voucherType: 'RECEIPT',
      amount: '100.00',
      status: 'PAID',
      source: 'IMPORT',
      sourceType: 'BANK',
      bankAccountId: ACC,
      cashBookId: null,
      branchId: BRANCH,
      branchIds: [BRANCH],
      importBatchId: res.importBatchId,
      createdBy: 'u1',
      transDate: '2026-12-01',
    });
    expect(saved[2]).toMatchObject({
      voucherType: 'PAYMENT',
      referenceNumber: 'FT9',
    });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('FOR UPDATE'),
      [ACC],
    );
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(saved[0]).not.toHaveProperty('rowNumber');
    expect(batches).toEqual([
      {
        id: res.importBatchId,
        sourceType: 'BANK',
        bankAccountId: ACC,
        cashBookId: null,
        branchId: BRANCH,
        createdCount: 3,
        updatedCount: 0,
        skippedCount: 1,
        dateFrom: '2026-12-01',
        dateTo: '2026-12-01',
        createdBy: 'u1',
      },
    ]);
  });

  it('dòng đã có: đổi thì cập nhật, không đổi thì bỏ qua; hết thay đổi thì 400', async () => {
    const existing = {
      id: 'old',
      referenceNumber: 'FT1',
      transactedAt: new Date('2026-12-01T03:00:00Z'),
      efdDate: null,
      debitAmount: '0',
      creditAmount: '100',
      balance: null,
      description: 'A',
      correspondentName: 'CTY A',
    };
    parse.mockResolvedValue(
      files([row({ referenceNumber: 'FT1', balance: 999 })]),
    );
    const a = setup({ existing: [{ ...existing }] });
    await expect(
      a.svc.import([file], { bankAccountId: ACC }),
    ).resolves.toMatchObject({ count: 0, updatedCount: 1 });
    expect(a.saved[0]).toMatchObject({ id: 'old', balance: '999' });

    parse.mockResolvedValue(files([row({ referenceNumber: 'FT1' })]));
    const b = setup({ existing: [{ ...existing }] });
    await expect(b.svc.import([file], { bankAccountId: ACC })).rejects.toThrow(
      'đã có trong hệ thống',
    );
  });

  it('hai file chồng ngày trong một lần import chỉ ghi dòng chung một lần', async () => {
    const shared = row({ referenceNumber: 'FT1' });
    parse.mockResolvedValue(
      files([shared], [{ ...shared }, row({ referenceNumber: 'FT2' })]),
    );
    const { svc, saved } = setup();
    await expect(
      svc.import([file, file], { bankAccountId: ACC }),
    ).resolves.toMatchObject({ count: 2, skippedCount: 1 });
    expect(saved.map((s) => s.dedupeKey)).toEqual(['REF_FT1', 'REF_FT2']);
  });

  it('dòng sai trong file mẫu chặn cả lần import, không mở transaction', async () => {
    const [bad] = files([row()]);
    bad.issues.push({ row: 4, message: 'Sai ngày', severity: 'error' });
    parse.mockResolvedValue([bad]);
    const { svc, dataSource } = setup();
    await expect(svc.import([file], { bankAccountId: ACC })).rejects.toThrow(
      'f1.xlsx, dòng 4: Sai ngày',
    );
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  describe('skipKeys', () => {
    const manual = {
      id: 'tay',
      source: 'MANUAL',
      referenceNumber: null,
      transactedAt: new Date('2026-12-01T08:00:00Z'),
      transDate: '2026-12-01',
      debitAmount: '0',
      creditAmount: '100',
    };
    const input = () =>
      files([
        row({ referenceNumber: 'FT1' }),
        row({ referenceNumber: 'FT2', creditAmount: 7 }),
      ]);

    it('bỏ dòng nghi trùng người dùng không chọn', async () => {
      parse.mockResolvedValue(input());
      const { svc, saved } = setup({ existing: [manual] });
      await expect(
        svc.import([file], { bankAccountId: ACC }, 'u1', ['REF_FT1']),
      ).resolves.toMatchObject({ count: 1, skippedCount: 1, suspectCount: 0 });
      expect(saved.map((s) => s.dedupeKey)).toEqual(['REF_FT2']);
    });

    it('không gửi skipKeys (client cũ): vẫn ghi và báo số dòng nghi trùng', async () => {
      parse.mockResolvedValue(input());
      const { svc } = setup({ existing: [manual] });
      await expect(
        svc.import([file], { bankAccountId: ACC }),
      ).resolves.toMatchObject({ count: 2, suspectCount: 1 });
    });

    it('khóa không còn trong file thì 409, không ghi', async () => {
      parse.mockResolvedValue(input());
      const { svc, saved } = setup();
      await expect(
        svc.import([file], { bankAccountId: ACC }, 'u1', ['REF_LA']),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(saved).toHaveLength(0);
    });
  });
});

describe('CashflowImportService.rollbackBatch', () => {
  it('xóa mềm cả lô', async () => {
    const { svc, manager } = setup({
      batch: [
        { id: 'a', inScope: true },
        { id: 'b', inScope: true },
      ],
    });
    await expect(svc.rollbackBatch('batch-1', BRANCH, 'u1')).resolves.toEqual({
      success: true,
      rolledBackCount: 2,
    });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('SET is_deleted = true'),
      [['a', 'b']],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('rolled_back_at = now()'),
      ['batch-1', 'u1'],
    );
  });

  it('lô trống hoặc có dòng ngoài chi nhánh thì 404', async () => {
    await expect(setup().svc.rollbackBatch('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      setup({ batch: [{ id: 'a', inScope: false }] }).svc.rollbackBatch(
        'x',
        BRANCH,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lô chỉ cập nhật dòng cũ: nói rõ không có dòng mới để hoàn tác', async () => {
    await expect(
      setup({ onlyUpdated: true }).svc.rollbackBatch('x'),
    ).rejects.toThrow('chỉ cập nhật dòng đã có');
  });

  it('chặn khi lô còn link hóa đơn / cấn trừ / phiếu garage', async () => {
    const { svc } = setup({
      batch: [{ id: 'a', inScope: true }],
      usage: { netOffs: 1 },
    });
    await expect(svc.rollbackBatch('x')).rejects.toThrow('cấn trừ: 1');
  });

  it('chặn khi dòng trong lô có tệp đính kèm, không xóa dòng nào', async () => {
    const { svc, manager } = setup({
      batch: [{ id: 'a', inScope: true }],
      usage: { attachments: 2 },
    });
    await expect(svc.rollbackBatch('x')).rejects.toThrow(
      '2 dòng đang có tệp đính kèm',
    );
    const sqls = manager.query.mock.calls.map(([sql]) => sql);
    expect(sqls.join()).toContain(
      "f.owner_type = 'CASHFLOW_MANAGEMENT_VOUCHER'",
    );
    expect(sqls.some((sql) => sql.includes('SET is_deleted = true'))).toBe(
      false,
    );
  });

  it('chặn khi dòng trong lô còn bút toán', async () => {
    const { svc } = setup({
      batch: [{ id: 'a', inScope: true }],
      usage: { journals: 2 },
    });
    await expect(svc.rollbackBatch('x')).rejects.toThrow('2 bút toán');
  });
});
