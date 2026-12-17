import { BadRequestException } from '@nestjs/common';
import { TransactionAccountingService } from './transaction-accounting.service';

describe('TransactionAccountingService', () => {
  let service: TransactionAccountingService;
  let transactionRepo: any;
  let dataSource: any;
  let accountingCoreService: any;
  let partnersService: { ensurePartnerForInvoiceKey: jest.Mock };

  beforeEach(() => {
    transactionRepo = {
      findOne: jest.fn(),
      create: jest.fn((dto) => ({ ...dto })),
      save: jest.fn(async (entity) => ({ id: 'txn-1', ...entity })),
    };

    dataSource = {
      query: jest.fn(),
    };

    accountingCoreService = {
      deleteJournalEntryBySource: jest.fn().mockResolvedValue(undefined),
      generateEntryNo: jest.fn().mockResolvedValue('BANK-0001'),
      createJournalEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
      createJournalEntriesForBranches: jest
        .fn()
        .mockResolvedValue({ id: 'je-1' }),
      getJournalEntriesBySource: jest.fn().mockResolvedValue([]),
    };

    partnersService = {
      ensurePartnerForInvoiceKey: jest.fn().mockResolvedValue('partner-new'),
    };

    service = new TransactionAccountingService(
      transactionRepo,
      dataSource,
      accountingCoreService,
      partnersService as never,
    );
  });

  it('updateTransaction không ghi đè description (diễn giải ngân hàng) nhưng lưu được note', async () => {
    transactionRepo.findOne.mockResolvedValue({
      id: 'txn-1',
      isDeleted: false,
      sourceType: 'BANK',
      description: 'BANK TEXT',
      note: null,
      branchId: null,
      branchIds: [],
      creditAmount: 0,
      debitAmount: 100,
      transDate: new Date('2026-07-23'),
    });
    dataSource.query.mockResolvedValue([]);

    await service.updateTransaction('txn-1', {
      description: 'SUA BANK TEXT',
      note: 'hoàn ứng',
    } as any);

    const saved = transactionRepo.save.mock.calls[0][0];
    expect(saved.description).toBe('BANK TEXT');
    expect(saved.note).toBe('hoàn ứng');
  });

  it('createManualTransaction throws when both bankAccountId and cashBookId are missing', async () => {
    await expect(
      service.createManualTransaction({
        sourceType: 'BANK',
        branchId: 'branch-1',
        transDate: new Date('2026-08-09'),
        debitAmount: 0,
        creditAmount: 100,
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('createManualTransaction persists transaction when source account is provided', async () => {
    const dto: any = {
      sourceType: 'BANK',
      branchId: 'branch-1',
      bankAccountId: 'bank-1',
      transDate: new Date('2026-08-09'),
      debitAmount: 0,
      creditAmount: 100,
      description: 'Thu tien',
    };

    dataSource.query.mockResolvedValueOnce([{ id: 'branch-1' }]);

    const result = await service.createManualTransaction(dto);

    expect(transactionRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        branchId: 'branch-1',
        branchIds: ['branch-1'],
      }),
    );
    expect(transactionRepo.save).toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'txn-1' }));
  });

  it('createManualTransaction keeps branch_id in sync with branch_ids', async () => {
    dataSource.query.mockResolvedValueOnce([
      { id: 'branch-a' },
      { id: 'branch-b' },
    ]);

    await service.createManualTransaction({
      sourceType: 'BANK',
      branchIds: ['branch-a', 'branch-b'],
      bankAccountId: 'bank-1',
      transDate: new Date('2026-08-09'),
      debitAmount: 0,
      creditAmount: 100,
      description: 'Thu tien',
    } as any);

    expect(transactionRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        branchIds: ['branch-a', 'branch-b'],
        branchId: 'branch-a',
      }),
    );
  });

  it('createManualTransaction rejects branch ids not found in branches_management', async () => {
    dataSource.query.mockResolvedValueOnce([{ id: 'branch-a' }]);

    await expect(
      service.createManualTransaction({
        sourceType: 'CASH',
        branchIds: ['branch-a', 'branch-missing'],
        cashBookId: 'cash-1',
        transDate: new Date('2026-08-09'),
        debitAmount: 0,
        creditAmount: 100,
      } as any),
    ).rejects.toThrow('Chi nhánh không tồn tại: branch-missing');
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('updateTransaction rejects a branchId not found in branches_management', async () => {
    transactionRepo.findOne.mockResolvedValue({
      id: 'txn-4',
      isDeleted: false,
      sourceType: 'CASH',
      description: 'CASH TEXT',
      note: null,
      branchId: null,
      branchIds: [],
      creditAmount: 0,
      debitAmount: 100,
      transDate: new Date('2026-07-23'),
    });
    dataSource.query.mockResolvedValueOnce([]);

    await expect(
      service.updateTransaction('txn-4', { branchId: 'branch-missing' } as any),
    ).rejects.toThrow(BadRequestException);
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  describe('cashflow classification / purpose pairing', () => {
    const baseCreateDto = {
      sourceType: 'BANK',
      branchId: 'branch-1',
      bankAccountId: 'bank-1',
      transDate: new Date('2026-08-09'),
      debitAmount: 0,
      creditAmount: 100,
    };

    beforeEach(() => {
      dataSource.query.mockResolvedValue([{ id: 'branch-1' }]);
    });

    it('createManualTransaction rejects purpose outside the chosen classification', async () => {
      await expect(
        service.createManualTransaction({
          ...baseCreateDto,
          cashflowClassification: 'FINANCING',
          cashflowPurpose: 'SALARY',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('createManualTransaction rejects purpose without classification', async () => {
      await expect(
        service.createManualTransaction({
          ...baseCreateDto,
          cashflowClassification: null,
          cashflowPurpose: 'LOAN',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('createManualTransaction accepts a valid pair', async () => {
      await expect(
        service.createManualTransaction({
          ...baseCreateDto,
          cashflowClassification: 'FINANCING',
          cashflowPurpose: 'LOAN',
        } as any),
      ).resolves.toBeDefined();
    });
  });
});
