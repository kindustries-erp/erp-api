import { BadRequestException, ConflictException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { JournalEntryLineEntity } from '../entities/journal-entry-line.entity';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import { JournalDimensionLookupService } from './journal-dimension-lookup.service';
import { JournalEntryCommandService } from './journal-entry-command.service';

function setup(
  entry: Partial<JournalEntryEntity> | null,
  accounts = 2,
  dimensionRows: object[] = [],
) {
  const entries = {
    findOne: jest.fn().mockResolvedValue(entry),
    find: jest.fn().mockResolvedValue(entry ? [entry] : []),
    update: jest.fn(),
    save: jest.fn((v: object) => Promise.resolve({ id: 'new', ...v })),
    create: jest.fn((v: object) => v),
  };
  const lines = {
    find: jest.fn().mockResolvedValue([]),
    delete: jest.fn(),
    insert: jest.fn(),
  };
  const chart = {
    count: jest.fn().mockResolvedValue(accounts),
    find: jest.fn().mockResolvedValue(dimensionRows),
  };
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.includes('max(') ? [{ last: 7 }] : []),
  );
  const manager = {
    getRepository: (target: unknown) =>
      target === JournalEntryEntity
        ? entries
        : target === JournalEntryLineEntity
          ? lines
          : target === ChartOfAccount
            ? chart
            : null,
    query,
  } as unknown as EntityManager;
  const dataSource = {
    transaction: <T>(run: (m: EntityManager) => Promise<T>) => run(manager),
  } as unknown as DataSource;
  return {
    service: new JournalEntryCommandService(
      dataSource,
      new JournalDimensionLookupService(),
    ),
    manager,
    entries,
    lines,
  };
}

const pending = {
  id: 'e1',
  status: 'PENDING' as const,
  entryDate: '2026-12-01',
};

describe('JournalEntryCommandService', () => {
  it('duyệt cấp số kế tiếp trong ngày', async () => {
    const { service, manager, entries } = setup(pending, 0);
    await expect(service.approve(manager, 'e1', 'u1')).resolves.toBe(
      'NKC-20261201-0008',
    );
    expect(entries.update).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ status: 'POSTED', approvedBy: 'u1' }),
    );
  });

  it('chỉ sửa và xóa được bút toán chờ duyệt', async () => {
    const { service } = setup({ ...pending, status: 'POSTED' });
    await expect(service.update('e1', {})).rejects.toThrow(BadRequestException);
    await expect(service.softDelete('e1')).rejects.toThrow(BadRequestException);
  });

  it('xóa áp cho cả cặp đang chờ, chặn khi cái kia đã ghi sổ', async () => {
    const own = { ...pending, sourceType: 'INVOICE' as const, sourceId: 's1' };
    const { service, entries } = setup(own);
    entries.find.mockResolvedValue([own, { ...own, id: 'e2' }]);
    await service.softDelete('e1');
    expect(entries.update.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      'e1',
      'e2',
    ]);
    entries.update.mockClear();
    entries.find.mockResolvedValue([
      own,
      { ...own, id: 'e2', status: 'POSTED' },
    ]);
    await expect(service.softDelete('e1')).rejects.toThrow(/đã ghi sổ/);
    expect(entries.update).not.toHaveBeenCalled();
  });

  it('sửa dòng lệch Nợ Có bị từ chối', async () => {
    const { service } = setup(pending);
    await expect(
      service.update('e1', {
        lines: [
          { accountId: 'a', debit: 10, credit: 0 },
          { accountId: 'b', debit: 0, credit: 9 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hạch toán tay khi đã ghi sổ thì báo trùng', async () => {
    const { service, manager } = setup({ ...pending, status: 'POSTED' });
    await expect(
      service.postManual(
        manager,
        { sourceType: 'BANK', sourceId: 's1' } as never,
        [
          { accountId: 'a', debit: 10, credit: 0, description: '' },
          { accountId: 'b', debit: 0, credit: 10, description: '' },
        ],
        'fp',
        'u1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  describe('tài khoản tách theo chi nhánh và hóa đơn', () => {
    const split = [
      { id: '331', accountCode: '331', baseAccountId: null, isPostable: false },
      {
        id: '331-pq-1',
        accountCode: '331011',
        baseAccountId: '331',
        branchId: 'pq',
        invoiceFlag: 1,
        isActive: true,
      },
      {
        id: '331-dt-1',
        accountCode: '331021',
        baseAccountId: '331',
        branchId: 'dt',
        invoiceFlag: 1,
        isActive: true,
      },
    ];
    const source = (branchIds: string[]) =>
      ({
        sourceType: 'INVOICE',
        sourceId: 's1',
        date: '2026-12-01',
        documentDate: null,
        description: 'HD1',
        subjectName: null,
        reference: null,
        branchIds,
      }) as never;
    const draft = (invoiceFlag: number | null) => ({
      lines: [
        {
          accountId: '1561',
          debit: 100,
          credit: 0,
          description: 'HD1',
          invoiceFlag,
        },
        {
          accountId: '331',
          debit: 0,
          credit: 100,
          description: 'HD1',
          invoiceFlag,
        },
      ],
      warnings: [],
      fingerprint: 'fp',
    });

    it('tạo bút toán: dòng vào tài khoản con của chi nhánh và lưu cờ hóa đơn', async () => {
      const { service, manager, lines, entries } = setup(null, 2, split);
      await service.createPending(manager, source(['pq']), draft(1), 'u1');
      expect(lines.insert).toHaveBeenCalledWith([
        expect.objectContaining({
          accountId: '1561',
          branchId: 'pq',
          invoiceFlag: 1,
        }),
        expect.objectContaining({
          accountId: '331-pq-1',
          branchId: 'pq',
          invoiceFlag: 1,
        }),
      ]);
      expect(entries.create).toHaveBeenCalledWith(
        expect.objectContaining({ warnings: [] }),
      );
    });

    it('chứng từ hai chi nhánh: mỗi phần vào tài khoản con của chi nhánh đó', async () => {
      const { service, manager, lines } = setup(null, 2, split);
      await service.createPending(
        manager,
        source(['pq', 'dt']),
        draft(1),
        'u1',
      );
      const written = (
        lines.insert.mock.calls[0][0] as { accountId: string; credit: string }[]
      ).filter((l) => Number(l.credit) > 0);
      expect(written.map((l) => [l.accountId, l.credit])).toEqual([
        ['331-pq-1', '50.00'],
        ['331-dt-1', '50.00'],
      ]);
    });

    it('vế tiền ghim: chia 2 chi nhánh nhưng TK tiền vào một TK con của chi nhánh danh mục', async () => {
      const money = [
        ...split,
        {
          id: '1121',
          accountCode: '1121',
          baseAccountId: null,
          isPostable: false,
        },
        {
          id: '1121-dt-0',
          accountCode: '1121020',
          baseAccountId: '1121',
          branchId: 'dt',
          invoiceFlag: 0,
          isActive: true,
        },
      ];
      const { service, manager, lines, entries } = setup(null, 2, money);
      await service.createPending(
        manager,
        {
          ...(source(['pq', 'dt']) as object),
          pinnedDimensions: [
            { accountId: '1121', branchId: 'dt', invoiceFlag: 0 },
          ],
        } as never,
        {
          lines: [
            {
              accountId: '331',
              debit: 100,
              credit: 0,
              description: 'BN',
              invoiceFlag: 1,
            },
            {
              accountId: '1121',
              debit: 0,
              credit: 100,
              description: 'BN',
              invoiceFlag: null,
            },
          ],
          warnings: [],
          fingerprint: 'fp',
        },
        'u1',
      );
      const written = lines.insert.mock.calls[0][0] as {
        accountId: string;
        debit: string;
        credit: string;
      }[];
      expect(written.map((l) => [l.accountId, l.debit, l.credit])).toEqual([
        ['331-pq-1', '50.00', '0.00'],
        ['1121-dt-0', '0.00', '100.00'],
        ['331-dt-1', '50.00', '0.00'],
      ]);
      expect(entries.create).toHaveBeenCalledWith(
        expect.objectContaining({ warnings: [] }),
      );
    });

    it('dòng tiền lệch sổ: TK tiền Y1, công nợ Y0 → thêm cặp 1388 Chuyển giữa sổ', async () => {
      const { service, manager, lines } = setup(null, 2, split);
      await service.createPending(
        manager,
        {
          ...(source(['dt']) as object),
          pinnedDimensions: [
            { accountId: '1121', branchId: 'dt', invoiceFlag: 1 },
          ],
          bookTransferAccountId: '1388',
        } as never,
        {
          lines: [
            {
              accountId: '1121',
              debit: 300,
              credit: 0,
              description: 'BC',
              invoiceFlag: 0,
            },
            {
              accountId: '131',
              debit: 0,
              credit: 300,
              description: 'BC',
              invoiceFlag: 0,
            },
          ],
          warnings: [],
          fingerprint: 'fp',
        },
        'u1',
      );
      const written = lines.insert.mock.calls[0][0] as {
        accountId: string;
        debit: string;
        credit: string;
        branchId: string;
        invoiceFlag: number;
        description: string;
      }[];
      expect(
        written.map((l) => [
          l.accountId,
          l.branchId,
          l.invoiceFlag,
          l.debit,
          l.credit,
        ]),
      ).toEqual([
        ['1121', 'dt', 1, '300.00', '0.00'],
        ['131', 'dt', 0, '0.00', '300.00'],
        ['1388', 'dt', 1, '0.00', '300.00'],
        ['1388', 'dt', 0, '300.00', '0.00'],
      ]);
      expect(written[2].description).toBe('Chuyển giữa sổ');
    });

    it('nguồn không có TK chuyển giữa sổ (hóa đơn, kho) thì không thêm dòng', async () => {
      const { service, manager, lines } = setup(null, 2, split);
      await service.createPending(
        manager,
        source(['pq']),
        {
          lines: [
            {
              accountId: '1561',
              debit: 5,
              credit: 0,
              description: 'x',
              invoiceFlag: 0,
            },
            {
              accountId: '1331',
              debit: 0,
              credit: 5,
              description: 'x',
              invoiceFlag: 1,
            },
          ],
          warnings: [],
          fingerprint: 'fp',
        },
        'u1',
      );
      expect(lines.insert.mock.calls[0][0]).toHaveLength(2);
    });

    it.each([
      ['thiếu chi nhánh', [] as string[], 1],
      ['chưa chọn có hay không hóa đơn', ['pq'], null],
      ['chưa sinh tài khoản con', ['lvl'], 1],
    ])('%s: giữ tài khoản gốc và gắn cảnh báo', async (_, branchIds, flag) => {
      const { service, manager, lines, entries } = setup(null, 2, split);
      await service.createPending(
        manager,
        source(branchIds),
        draft(flag),
        'u1',
      );
      expect(lines.insert).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ accountId: '331' })]),
      );
      expect(entries.create).toHaveBeenCalledWith(
        expect.objectContaining({ warnings: ['CHILD_ACCOUNT_MISSING'] }),
      );
    });

    it('sửa tay từ chối tài khoản đã tách', async () => {
      const { service } = setup(pending, 2, split);
      await expect(
        service.update('e1', {
          lines: [
            { accountId: '1561', debit: 10, credit: 0 },
            { accountId: '331', debit: 0, credit: 10 },
          ],
        }),
      ).rejects.toThrow('hãy chọn tài khoản con');
    });

    it('sửa tay chọn tài khoản con: dòng nhận chi nhánh và cờ của tài khoản con', async () => {
      const { service, lines } = setup(pending, 2, split);
      await service.update('e1', {
        lines: [
          { accountId: '1561', debit: 10, credit: 0 },
          { accountId: '331-dt-1', debit: 0, credit: 10 },
        ],
      });
      expect(lines.insert).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: '331-dt-1',
            branchId: 'dt',
            invoiceFlag: 1,
          }),
        ]),
      );
    });

    it('đổi chi nhánh dòng tiền: bỏ dòng chuyển sổ cũ, vế tiền giữ ghim, cân lại theo chi nhánh mới', async () => {
      const { service, manager, lines } = setup(pending, 2, split);
      lines.find.mockResolvedValue([
        {
          accountId: '1121',
          debit: '100',
          credit: '0',
          branchId: 'dt',
          invoiceFlag: 1,
          description: 'BN',
        },
        {
          accountId: '331-dt-1',
          debit: '0',
          credit: '100',
          branchId: 'dt',
          invoiceFlag: 1,
          description: 'BN',
        },
      ]);
      await service.reallocate(manager, 'BANK', 's1', ['pq'], {
        pinnedDimensions: [
          { accountId: '1121', branchId: 'dt', invoiceFlag: 1 },
        ],
        bookTransferAccountId: '1388',
      });
      const written = (
        lines.insert.mock.calls[0][0] as {
          accountId: string;
          branchId: string;
          debit: string;
          credit: string;
        }[]
      ).map((l) => [l.accountId, l.branchId, l.debit, l.credit]);
      expect(written).toEqual([
        ['1121', 'dt', '100.00', '0.00'],
        ['331-pq-1', 'pq', '0.00', '100.00'],
        ['1388', 'dt', '0.00', '100.00'],
        ['1388', 'pq', '100.00', '0.00'],
      ]);

      // Chạy lại trên kết quả (có dòng 1388): bỏ dòng cũ, không nhân đôi.
      lines.insert.mockClear();
      lines.find.mockResolvedValue(
        written.map(([accountId, branchId, debit, credit]) => ({
          accountId,
          branchId,
          debit,
          credit,
          invoiceFlag: 1,
          description: accountId === '1388' ? 'Chuyển giữa sổ' : 'BN',
        })),
      );
      await service.reallocate(manager, 'BANK', 's1', ['pq'], {
        pinnedDimensions: [
          { accountId: '1121', branchId: 'dt', invoiceFlag: 1 },
        ],
        bookTransferAccountId: '1388',
      });
      expect(lines.insert.mock.calls[0][0]).toHaveLength(4);
    });

    it('dòng rơi vào sổ chưa có bút toán: không ghi thiếu dòng, đánh dấu lệch nguồn', async () => {
      const { service, manager, lines, entries } = setup(
        { ...pending, invoiceFlag: 1 },
        2,
        split,
      );
      lines.find.mockResolvedValue([
        {
          accountId: '1561',
          debit: '100',
          credit: '0',
          branchId: 'pq',
          invoiceFlag: 0,
          description: 'HD1',
        },
        {
          accountId: '331-pq-1',
          debit: '0',
          credit: '100',
          branchId: 'pq',
          invoiceFlag: 1,
          description: 'HD1',
        },
      ]);
      await service.reallocate(manager, 'INVOICE', 's1', ['dt']);
      expect(lines.insert).not.toHaveBeenCalled();
      expect(entries.update).toHaveBeenCalledWith(expect.anything(), {
        isStale: true,
      });
    });

    it('đổi chi nhánh chứng từ: chọn lại tài khoản con theo chi nhánh mới', async () => {
      const { service, manager, lines, entries } = setup(
        { ...pending, warnings: ['CHILD_ACCOUNT_MISSING'] },
        2,
        split,
      );
      lines.find.mockResolvedValue([
        {
          accountId: '1561',
          debit: '100',
          credit: '0',
          branchId: 'pq',
          invoiceFlag: 1,
          description: 'HD1',
        },
        {
          accountId: '331-pq-1',
          debit: '0',
          credit: '100',
          branchId: 'pq',
          invoiceFlag: 1,
          description: 'HD1',
        },
      ]);
      await service.reallocate(manager, 'INVOICE', 's1', ['dt']);
      expect(lines.insert).toHaveBeenCalledWith([
        expect.objectContaining({ accountId: '1561', branchId: 'dt' }),
        expect.objectContaining({
          accountId: '331-dt-1',
          branchId: 'dt',
          invoiceFlag: 1,
        }),
      ]);
      expect(entries.update).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({
          branchIds: ['dt'],
          warnings: [],
        }),
      );
    });
  });

  describe('mỗi bút toán một sổ', () => {
    const mixed = [
      { accountId: 'a', debit: 10, credit: 0, invoiceFlag: 1 },
      { accountId: 'b', debit: 0, credit: 10, invoiceFlag: 0 },
    ];

    it('bút toán nhập tay trộn hai sổ bị từ chối', async () => {
      const { service } = setup(null);
      await expect(
        service.createManual(
          { entryDate: '2026-12-01', description: 'x', lines: mixed },
          'u1',
        ),
      ).rejects.toThrow('Mỗi bút toán chỉ thuộc một sổ');
    });

    it('bút toán nhập tay một sổ mang cờ của sổ đó', async () => {
      const { service, entries } = setup(null);
      await service.createManual(
        {
          entryDate: '2026-12-01',
          description: 'x',
          lines: mixed.map((l) => ({ ...l, invoiceFlag: 0 })),
        },
        'u1',
      );
      expect(entries.create).toHaveBeenCalledWith(
        expect.objectContaining({ invoiceFlag: 0 }),
      );
    });

    it('sửa dòng sang sổ khác với sổ của bút toán bị từ chối', async () => {
      const { service } = setup({ ...pending, invoiceFlag: 1 });
      await expect(
        service.update('e1', {
          lines: mixed.map((l) => ({ ...l, invoiceFlag: 0 })),
        }),
      ).rejects.toThrow('Mỗi bút toán chỉ thuộc một sổ');
    });

    it('gỡ hạch toán thì gỡ cả hai bút toán cặp', async () => {
      const { service, manager, entries } = setup(null);
      entries.find.mockResolvedValue([
        { id: 'e1', status: 'POSTED', invoiceFlag: 1 },
        { id: 'e0', status: 'PENDING', invoiceFlag: 0 },
      ]);
      await service.unpostSource(manager, 'INVOICE', 's1', 'u1');
      expect(entries.update).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({ status: 'CANCELLED' }),
      );
      expect(entries.update).toHaveBeenCalledWith('e0', { isDeleted: true });
    });

    it('đổi chi nhánh thì mỗi bút toán cặp chỉ nhận dòng của sổ mình', async () => {
      const { service, manager, entries, lines } = setup(null);
      entries.find.mockResolvedValue([
        { id: 'e1', status: 'PENDING', invoiceFlag: 1 },
        { id: 'e0', status: 'PENDING', invoiceFlag: 0 },
      ]);
      const row = (accountId: string, debit: number, invoiceFlag: number) => ({
        accountId,
        debit: String(debit),
        credit: String(debit ? 0 : 100),
        branchId: 'pq',
        invoiceFlag,
        description: accountId === 'T' ? 'Chuyển giữa sổ' : 'HD1',
      });
      lines.find.mockImplementation(
        ({ where }: { where: { entryId: string } }) =>
          Promise.resolve(
            where.entryId === 'e1'
              ? [row('1561', 100, 1), row('T', 0, 1)]
              : [row('T', 100, 0), row('331', 0, 0)],
          ),
      );
      await service.reallocate(manager, 'INVOICE', 's1', ['dt']);
      const written = lines.insert.mock.calls.map((call: unknown[]) =>
        (call[0] as { invoiceFlag: number; branchId: string }[]).map(
          (l) => `${l.invoiceFlag}:${l.branchId}`,
        ),
      );
      expect(written).toEqual([
        ['1:dt', '1:dt'],
        ['0:dt', '0:dt'],
      ]);
    });
  });
});
