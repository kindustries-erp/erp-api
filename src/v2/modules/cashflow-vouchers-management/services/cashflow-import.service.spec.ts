import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { LegacyBankTransactionMirrorService } from '../legacy/legacy-bank-transaction-mirror.service';
import {
  parseStatementFiles,
  type ParsedStatementRow,
} from '../legacy/legacy-statement-parsers';
import { CashflowImportService } from './cashflow-import.service';
import type { ManagementVoucherCodeService } from './management-voucher-code.service';

jest.mock('../legacy/legacy-statement-parsers', () => ({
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

function setup(
  opts: {
    account?: boolean;
    existing?: Record<string, unknown>[];
    batch?: { id: string; inScope: boolean }[];
    usage?: Record<string, number>;
  } = {},
) {
  const saved: Record<string, unknown>[] = [];
  const repo = {
    create: jest.fn((x: Record<string, unknown>) => ({
      id: `new-${saved.length + Math.random()}`,
      ...x,
    })),
    save: jest.fn((xs: Record<string, unknown>[]) => {
      saved.push(...xs);
      return Promise.resolve(xs);
    }),
    createQueryBuilder: jest.fn(() => {
      const qb = {
        where: () => qb,
        andWhere: () => qb,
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
    next: jest.fn(() =>
      Promise.resolve(`BNK-20261201-${String(++seq).padStart(4, '0')}`),
    ),
  };
  const mirror = { mirror: jest.fn().mockResolvedValue(undefined) };
  const svc = new CashflowImportService(
    dataSource as unknown as DataSource,
    codes as unknown as ManagementVoucherCodeService,
    mirror as unknown as LegacyBankTransactionMirrorService,
  );
  return { svc, saved, manager, mirror, codes, dataSource };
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
  ])('chặn %s', async (_n, files, target) => {
    const { svc } = setup();
    await expect(svc.import(files, target)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('tài khoản không tồn tại thì 400', async () => {
    const { svc } = setup({ account: false });
    await expect(svc.import([file], { bankAccountId: ACC })).rejects.toThrow(
      'không tồn tại',
    );
  });

  it('dòng mới: cấp mã, gắn lô + chi nhánh, mirror V1; dòng trùng trong file bị bỏ', async () => {
    parse.mockResolvedValue([
      row(),
      row(),
      row({ referenceNumber: 'FT9', creditAmount: 0, debitAmount: 50 }),
      row({ creditAmount: 0 }),
    ]);
    const { svc, saved, mirror, manager, dataSource } = setup();
    const res = await svc.import(
      [file],
      { bankAccountId: ACC, branchId: BRANCH },
      'u1',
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
      count: 2,
      updatedCount: 0,
      skippedCount: 2,
    });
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
    expect(saved[1]).toMatchObject({
      voucherType: 'PAYMENT',
      referenceNumber: 'FT9',
    });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('FOR UPDATE'),
      [ACC],
    );
    expect(mirror.mirror).toHaveBeenCalledWith(
      manager,
      saved.map((s) => s.id),
    );
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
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
    parse.mockResolvedValue([row({ referenceNumber: 'FT1', balance: 999 })]);
    const a = setup({ existing: [{ ...existing }] });
    await expect(
      a.svc.import([file], { bankAccountId: ACC }),
    ).resolves.toMatchObject({ count: 0, updatedCount: 1 });
    expect(a.saved[0]).toMatchObject({ id: 'old', balance: '999' });

    parse.mockResolvedValue([row({ referenceNumber: 'FT1' })]);
    const b = setup({ existing: [{ ...existing }] });
    await expect(b.svc.import([file], { bankAccountId: ACC })).rejects.toThrow(
      'đã có trong hệ thống',
    );
    expect(b.mirror.mirror).not.toHaveBeenCalled();
  });
});

describe('CashflowImportService.rollbackBatch', () => {
  it('xóa mềm cả lô và mirror V1', async () => {
    const { svc, manager, mirror } = setup({
      batch: [
        { id: 'a', inScope: true },
        { id: 'b', inScope: true },
      ],
    });
    await expect(svc.rollbackBatch('batch-1', BRANCH)).resolves.toEqual({
      success: true,
      rolledBackCount: 2,
    });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('SET is_deleted = true'),
      [['a', 'b']],
    );
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['a', 'b']);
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

  it('chặn khi lô còn link hóa đơn / cấn trừ / phiếu garage', async () => {
    const { svc, mirror } = setup({
      batch: [{ id: 'a', inScope: true }],
      usage: { netOffs: 1 },
    });
    await expect(svc.rollbackBatch('x')).rejects.toThrow('cấn trừ: 1');
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('chặn khi dòng trong lô còn bút toán', async () => {
    const { svc, mirror } = setup({
      batch: [{ id: 'a', inScope: true }],
      usage: { journals: 2 },
    });
    await expect(svc.rollbackBatch('x')).rejects.toThrow('2 bút toán');
    expect(mirror.mirror).not.toHaveBeenCalled();
  });
});
