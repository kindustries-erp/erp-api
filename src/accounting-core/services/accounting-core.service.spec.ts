import { BadRequestException, ConflictException } from '@nestjs/common';
import { AccountingCoreService } from './accounting-core.service';

describe('AccountingCoreService', () => {
  let service: AccountingCoreService;
  let chartOfAccountRepo: any;
  let journalEntryRepo: any;
  let journalEntryLineRepo: any;
  let chartOfAccounts: any;

  beforeEach(() => {
    chartOfAccountRepo = { findOne: jest.fn().mockResolvedValue({ id: 'a1' }) };
    chartOfAccounts = {
      create: jest.fn().mockResolvedValue({ data: { id: 'a1' } }),
      update: jest.fn().mockResolvedValue({ data: { id: 'a1' } }),
      remove: jest.fn().mockResolvedValue({}),
    };

    journalEntryRepo = {
      createQueryBuilder: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((data) => data),
      save: jest.fn().mockImplementation((data) => Promise.resolve(data)),
      manager: {
        query: jest.fn().mockResolvedValue([{ current_value: 1 }]),
      },
    };

    journalEntryLineRepo = {
      create: jest.fn().mockImplementation((data) => data),
    };

    service = new AccountingCoreService(
      chartOfAccountRepo,
      journalEntryRepo,
      journalEntryLineRepo,
      chartOfAccounts,
    );
  });

  describe('ghi tài khoản ủy quyền sang V2', () => {
    it('tạo: đổi tên trường V1, trả bản ghi V1', async () => {
      await expect(
        service.createChartOfAccount({
          account_code: ' 341 ',
          account_name: 'Vay',
          account_type: 'liability',
        }),
      ).resolves.toEqual({ id: 'a1' });
      expect(chartOfAccounts.create).toHaveBeenCalledWith({
        accountCode: '341',
        accountName: 'Vay',
        accountType: 'LIABILITY',
        parentId: null,
        isActive: true,
      });
    });

    it('trùng mã vẫn trả 400 như V1', async () => {
      chartOfAccounts.update.mockRejectedValue(new ConflictException('trùng'));
      await expect(
        service.updateChartOfAccount('a1', { accountCode: '111' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('xóa đi qua V2', async () => {
      await service.deleteChartOfAccount('a1');
      expect(chartOfAccounts.remove).toHaveBeenCalledWith('a1');
    });
  });

  describe('getJournalEntries', () => {
    it('queries with pagination, filters and sorting', async () => {
      const qbMock: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({
          totalDebit: '5000000',
          totalCredit: '5000000',
          totalLines: '4',
        }),
        getMany: jest.fn().mockResolvedValue([]),
        getManyAndCount: jest.fn().mockResolvedValue([
          [
            {
              id: 'je-1',
              entryNo: 'CT-01',
              lines: [
                { debit: 2500000, credit: 0 },
                { debit: 0, credit: 2500000 },
              ],
            },
          ],
          2,
        ]),
      };
      qbMock.clone = jest.fn().mockReturnValue(qbMock);
      journalEntryRepo.createQueryBuilder.mockReturnValue(qbMock);

      const result = await service.getJournalEntries({
        page: 1,
        pageSize: 1,
        branchId: 'b-1',
        startDate: '2026-09-01',
        endDate: '2026-09-30',
        sourceType: 'CASHFLOW',
        search: 'Tiền điện',
        sort: '-date',
        column_filters: JSON.stringify({
          _entryNo: ['__ALL_MATCHING__', 'CT-01'],
          _opposingAccount: ['__BLANK__', '331'],
        }),
        column_search: JSON.stringify({ description: 'điện', debit: '1000' }),
      });

      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(1);
      expect(result.total).toBe(2);
      expect(result.items).toHaveLength(1);
      expect(result.totals).toEqual({
        grandTotalDebit: 5000000,
        grandTotalCredit: 5000000,
        cumulativeDebit: 2500000,
        cumulativeCredit: 2500000,
        totalLines: 4,
        cumulativeLines: 2,
      });
      expect(qbMock.skip).toHaveBeenCalledWith(0);
      expect(qbMock.take).toHaveBeenCalledWith(1);
      expect(qbMock.andWhere).toHaveBeenCalledWith('je.branchId = :branchId', {
        branchId: 'b-1',
      });
    });
  });

  describe('getJournalEntriesColumnOptions', () => {
    it('returns distinct column options for entryNo', async () => {
      const qbMock: any = {
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawMany: jest
          .fn()
          .mockResolvedValue([{ value: 'CT-01' }, { value: 'CT-02' }]),
      };
      journalEntryRepo.createQueryBuilder.mockReturnValue(qbMock);

      const result = await service.getJournalEntriesColumnOptions(
        '_entryNo',
        'CT',
        1,
        20,
      );
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toEqual({ label: 'CT-01', value: 'CT-01' });
      expect(result.total).toBe(2);
    });

    it('returns distinct column options for description', async () => {
      const qbMock: any = {
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([{ value: 'Mua hàng' }]),
      };
      journalEntryRepo.createQueryBuilder.mockReturnValue(qbMock);

      const result = await service.getJournalEntriesColumnOptions(
        'description',
        'Mua',
        1,
        20,
      );
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toEqual({ label: 'Mua hàng', value: 'Mua hàng' });
    });
  });

  describe('getJournalEntryById', () => {
    it('returns null if input is empty or invalid', async () => {
      const result = await service.getJournalEntryById('' as any);
      expect(result).toBeNull();
    });

    it('queries by je.id when given a valid UUID', async () => {
      const mockEntry = {
        id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        entryNo: 'UNT-01',
      };
      const qbMock: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockEntry),
      };
      journalEntryRepo.createQueryBuilder.mockReturnValue(qbMock);

      const result = await service.getJournalEntryById(
        'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      );

      expect(qbMock.where).toHaveBeenCalledWith('je.id = :id', {
        id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      });
      expect(result).toEqual(mockEntry);
    });

    it('queries by je.entryNo when given a non-UUID string like "JE-101"', async () => {
      const mockEntry = {
        id: 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
        entryNo: 'JE-101',
      };
      const qbMock: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockEntry),
      };
      journalEntryRepo.createQueryBuilder.mockReturnValue(qbMock);

      const result = await service.getJournalEntryById('JE-101');

      expect(qbMock.where).toHaveBeenCalledWith('je.entryNo = :entryNo', {
        entryNo: 'JE-101',
      });
      expect(result).toEqual(mockEntry);
    });
  });

  describe('getChartOfAccountById', () => {
    it('queries by coa.id when given a valid UUID', async () => {
      const mockAccount = {
        id: 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
        accountCode: '1111',
      };
      const qbMock: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockAccount),
      };
      chartOfAccountRepo.createQueryBuilder = jest.fn().mockReturnValue(qbMock);

      const result = await service.getChartOfAccountById(
        'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
      );

      expect(qbMock.andWhere).toHaveBeenCalledWith('coa.id = :id', {
        id: 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
      });
      expect(result).toEqual(mockAccount);
    });

    it('queries by coa.accountCode when given a non-UUID code like "1111"', async () => {
      const mockAccount = {
        id: 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
        accountCode: '1111',
      };
      const qbMock: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockAccount),
      };
      chartOfAccountRepo.createQueryBuilder = jest.fn().mockReturnValue(qbMock);

      const result = await service.getChartOfAccountById('1111');

      expect(qbMock.andWhere).toHaveBeenCalledWith('coa.accountCode = :code', {
        code: '1111',
      });
      expect(result).toEqual(mockAccount);
    });
  });
});
