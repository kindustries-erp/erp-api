import { BadRequestException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { JournalEntryLineEntity } from '../entities/journal-entry-line.entity';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import { JournalDimensionLookupService } from './journal-dimension-lookup.service';
import { JournalEntryCommandService } from './journal-entry-command.service';

function setup() {
  const entries = {
    save: jest.fn((v: object) => Promise.resolve({ id: 'm1', ...v })),
    create: jest.fn((v: object) => v),
  };
  const lines = { delete: jest.fn(), insert: jest.fn() };
  const chart = {
    count: jest.fn().mockResolvedValue(2),
    find: jest.fn().mockResolvedValue([]),
  };
  const manager = {
    getRepository: (t: unknown) =>
      t === JournalEntryEntity
        ? entries
        : t === JournalEntryLineEntity
          ? lines
          : t === ChartOfAccount
            ? chart
            : null,
    query: jest.fn().mockResolvedValue([]),
  } as unknown as EntityManager;
  const dataSource = {
    transaction: <T>(run: (m: EntityManager) => Promise<T>) => run(manager),
  } as unknown as DataSource;
  return {
    service: new JournalEntryCommandService(
      dataSource,
      new JournalDimensionLookupService(),
    ),
    entries,
    lines,
  };
}

describe('JournalEntryCommandService.createManual', () => {
  it('tạo bút toán MANUAL chờ duyệt, không chứng từ nguồn, lưu dòng và nhãn', async () => {
    const { service, entries, lines } = setup();
    const id = await service.createManual(
      {
        entryDate: '2025-12-31T00:00:00Z',
        description: 'Số dư đầu kỳ',
        extraData: { kind: 'OPENING_BALANCE' },
        lines: [
          { accountId: '1111', debit: 500, credit: 0, branchId: 'dt' },
          { accountId: '4111', debit: 0, credit: 500 },
        ],
      },
      'u1',
    );
    expect(id).toBe('m1');
    expect(entries.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: 'MANUAL',
        sourceId: null,
        status: 'PENDING',
        origin: 'MANUAL',
        entryDate: '2025-12-31',
        totalAmount: '500.00',
        branchIds: ['dt'],
        extraData: { kind: 'OPENING_BALANCE' },
        createdBy: 'u1',
      }),
    );
    expect(lines.insert).toHaveBeenCalled();
  });

  it('từ chối bút toán lệch Nợ Có', async () => {
    const { service, entries } = setup();
    await expect(
      service.createManual(
        {
          entryDate: '2025-12-31',
          description: 'x',
          lines: [
            { accountId: '1111', debit: 500, credit: 0 },
            { accountId: '4111', debit: 0, credit: 400 },
          ],
        },
        null,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(entries.save).not.toHaveBeenCalled();
  });
});
