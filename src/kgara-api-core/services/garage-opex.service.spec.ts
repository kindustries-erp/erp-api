import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GarageOpexService } from './garage-opex.service';
import { KgaraOperatingExpense } from '../entities/kgara_operating_expense.entity';

describe('GarageOpexService', () => {
  let service: GarageOpexService;
  let opexRepo: any;

  const mockOpexItems = [
    {
      id: 'uuid-1',
      periodYear: 2026,
      periodMonth: 8,
      categoryKey: 'NHAN_SU',
      categoryName: 'Nhân sự xưởng',
      amount: 76500000,
      ojAmount: 10000000,
      note: 'Lương KTV',
      createdAt: new Date(),
    },
    {
      id: 'uuid-2',
      periodYear: 2026,
      periodMonth: 8,
      categoryKey: 'HOA_HONG_KHAC',
      categoryName: 'Hoa hồng khác',
      amount: 5621059,
      ojAmount: 1200000,
      note: 'Hoa hồng khác / điều chỉnh',
      createdAt: new Date(),
    },
    {
      id: 'uuid-3',
      periodYear: 2026,
      periodMonth: 8,
      categoryKey: 'HOA_HONG_TRUC_TIEP',
      categoryName: 'Hoa hồng trực tiếp KTV',
      amount: 2500000,
      ojAmount: 500000,
      note: 'Hoa hồng tính vào giá vốn',
      createdAt: new Date(),
    },
    {
      id: 'uuid-4',
      periodYear: 2026,
      periodMonth: 8,
      categoryKey: 'LAI_VAY',
      categoryName: 'Chi phí lãi vay ngân hàng',
      amount: 4500000,
      ojAmount: 1000000,
      note: 'Lãi vay kỳ tháng 8',
      createdAt: new Date(),
    },
  ];

  beforeEach(async () => {
    opexRepo = {
      createQueryBuilder: jest.fn(() => ({
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        getManyAndCount: jest
          .fn()
          .mockResolvedValue([mockOpexItems, mockOpexItems.length]),
        getRawMany: jest.fn().mockResolvedValue([{ value: 'Nhân sự xưởng' }]),
      })),
      find: jest.fn().mockResolvedValue(mockOpexItems),
      findOne: jest.fn().mockResolvedValue({ ...mockOpexItems[0] }),
      create: jest.fn().mockImplementation((dto) => ({ ...dto })),
      save: jest
        .fn()
        .mockImplementation((item) =>
          Promise.resolve({ id: item.id || 'uuid-new', ...item }),
        ),
      remove: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GarageOpexService,
        {
          provide: getRepositoryToken(KgaraOperatingExpense),
          useValue: opexRepo,
        },
      ],
    }).compile();

    service = module.get<GarageOpexService>(GarageOpexService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should get list of opex with pagination and formatted period', async () => {
    const res = await service.getList({ year: 2026, month: 8 });
    expect(res.data).toHaveLength(4);
    expect(res.data[0].period).toBe('08/2026');
    expect(res.data[0].ojAmount).toBe(10000000);
    expect(res.total).toBe(4);
  });

  it('should separate OPEX, DirectCost, FinancialExpense and Commission in getSummaryByPeriod with oj totals', async () => {
    const summary = await service.getSummaryByPeriod(2026, 8);
    expect(summary.opex.total).toBe(76500000);
    expect(summary.opex.ojTotal).toBe(10000000);
    expect(summary.opex.items).toHaveLength(1);
    expect(summary.financialExpense.total).toBe(4500000);
    expect(summary.financialExpense.ojTotal).toBe(1000000);
    expect(summary.financialExpense.items).toHaveLength(1);
    expect(summary.commission.total).toBe(5621059);
    expect(summary.commission.ojTotal).toBe(1200000);
    expect(summary.commission.items).toHaveLength(1);
    expect(summary.directCost.total).toBe(2500000);
    expect(summary.directCost.ojTotal).toBe(500000);
    expect(summary.directCost.items).toHaveLength(1);
  });

  it('should create new opex item with ojAmount', async () => {
    const dto = {
      periodYear: 2026,
      periodMonth: 8,
      categoryKey: 'THUE_MAT_BANG',
      categoryName: 'Thuê mặt bằng',
      amount: 30000000,
      ojAmount: 5000000,
      note: 'Tháng 8/2026',
    };
    const created = await service.create(dto);
    expect(created.amount).toBe(30000000);
    expect(created.ojAmount).toBe(5000000);
    expect(created.period).toBe('08/2026');
  });

  it('should update opex item with ojAmount', async () => {
    const updated = await service.update('uuid-1', {
      amount: 80000000,
      ojAmount: 12000000,
    });
    expect(updated.amount).toBe(80000000);
    expect(updated.ojAmount).toBe(12000000);
  });

  it('should apply recurring changes for this period only', async () => {
    const result = await service.applyRecurring('uuid-1', {
      applyScope: 'this',
      amount: 85000000,
      ojAmount: 15000000,
      categoryKey: 'NHAN_SU',
      categoryName: 'Nhân sự xưởng',
    });
    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    expect(result.item.amount).toBe(85000000);
    expect(result.item.ojAmount).toBe(15000000);
  });

  it('should apply recurring changes for this and future periods', async () => {
    opexRepo.findOne = jest.fn().mockImplementation(({ where }) => {
      if (where.id) {
        return Promise.resolve({ ...mockOpexItems[0] });
      }
      // Return null for future periods to simulate new records creation
      return Promise.resolve(null);
    });

    const result = await service.applyRecurring('uuid-1', {
      applyScope: 'this_and_future',
      amount: 90000000,
      ojAmount: 18000000,
      categoryKey: 'NHAN_SU',
      categoryName: 'Nhân sự xưởng',
      recurrenceType: 'monthly',
      untilYear: 2026,
      untilMonth: 10,
    });

    // August (current updated) + Sept (created) + Oct (created) = 1 updated + 2 created = 3 total
    expect(result.updated).toBe(1);
    expect(result.created).toBe(2);
    expect(result.total).toBe(3);
    expect(result.item.amount).toBe(90000000);
    expect(result.item.ojAmount).toBe(18000000);
  });

  it('should delete opex item', async () => {
    const result = await service.delete('uuid-1');
    expect(result.success).toBe(true);
  });

  it('should throw BadRequestException when trying to manually create HOA_HONG_SALE or HOA_HONG_DV', async () => {
    await expect(
      service.create({
        periodYear: 2026,
        periodMonth: 8,
        categoryKey: 'HOA_HONG_SALE',
        categoryName: 'Hoa hồng Sale',
        amount: 5000000,
      }),
    ).rejects.toThrow(
      'Hoa hồng Sale và Hoa hồng Dịch vụ được hệ thống tự động tính toán',
    );

    await expect(
      service.create({
        periodYear: 2026,
        periodMonth: 8,
        categoryKey: 'HOA_HONG_DV',
        categoryName: 'Hoa hồng DV',
        amount: 5000000,
      }),
    ).rejects.toThrow(
      'Hoa hồng Sale và Hoa hồng Dịch vụ được hệ thống tự động tính toán',
    );
  });

  describe('dòng opex sinh từ phiếu chi garage', () => {
    const sourced = {
      id: 'uuid-src',
      periodYear: 2026,
      periodMonth: 10,
      categoryKey: 'CHI_PHI_TRUC_TIEP_KHAC',
      categoryName: 'Chi phí trực tiếp khác (Tính vào Giá vốn)',
      amount: 1200000,
      ojAmount: 0,
      sourceCashflowVoucherId: 'voucher-1',
      createdAt: new Date(),
    };

    it('tính vào directCost (Giá vốn), không vào opex', async () => {
      opexRepo.find.mockResolvedValue([sourced]);
      const summary = await service.getSummaryByPeriod(2026, 10);
      expect(summary.directCost.total).toBe(1200000);
      expect(summary.directCost.items).toHaveLength(1);
      expect(summary.opex.total).toBe(0);
    });

    it('HHBH vào selling (Chi phí bán hàng), không vào giá vốn hay opex', async () => {
      opexRepo.find.mockResolvedValue([
        {
          ...sourced,
          id: 'uuid-hhbh',
          categoryKey: 'HHBH',
          categoryName: 'HHBH',
          amount: 900000,
          ojAmount: 100000,
        },
      ]);
      const summary = await service.getSummaryByPeriod(2026, 10);
      expect(summary.selling.total).toBe(900000);
      expect(summary.selling.ojTotal).toBe(100000);
      expect(summary.selling.items).toHaveLength(1);
      expect(summary.directCost.total).toBe(0);
      expect(summary.commission.total).toBe(0);
      expect(summary.opex.total).toBe(0);
    });

    it('CHI_NGOAI_PHIEU_DV vào directCost (Giá vốn)', async () => {
      opexRepo.find.mockResolvedValue([
        { ...sourced, categoryKey: 'CHI_NGOAI_PHIEU_DV', amount: 450000 },
      ]);
      const summary = await service.getSummaryByPeriod(2026, 10);
      expect(summary.directCost.total).toBe(450000);
      expect(summary.opex.total).toBe(0);
    });

    it('VAT_TU_TIEU_HAO vào directCost (Giá vốn)', async () => {
      opexRepo.find.mockResolvedValue([
        { ...sourced, categoryKey: 'VAT_TU_TIEU_HAO', amount: 300000 },
      ]);
      const summary = await service.getSummaryByPeriod(2026, 10);
      expect(summary.directCost.total).toBe(300000);
      expect(summary.selling.total).toBe(0);
    });

    it('chặn sửa, xóa và áp dụng định kỳ thủ công', async () => {
      opexRepo.findOne.mockResolvedValue({ ...sourced });
      await expect(service.update('uuid-src', { amount: 1 })).rejects.toThrow(
        'phiếu chi garage',
      );
      await expect(service.delete('uuid-src')).rejects.toThrow(
        'phiếu chi garage',
      );
      await expect(
        service.applyRecurring('uuid-src', {
          applyScope: 'this',
          amount: 1,
        }),
      ).rejects.toThrow('phiếu chi garage');
      expect(opexRepo.remove).not.toHaveBeenCalled();
    });
  });

  it('should throw BadRequestException when trying to edit auto commission virtual id', async () => {
    await expect(
      service.update('auto-sale-2026-08', {
        amount: 5000000,
      }),
    ).rejects.toThrow('Hoa hồng tự động không thể chỉnh sửa trực tiếp');
  });
  describe('chiếu sang opex V2 (GARAGE_OPEX_PROJECTOR)', () => {
    const projector = {
      projectIds: jest.fn().mockResolvedValue(undefined),
      projectByVoucher: jest.fn(),
      removeIds: jest.fn().mockResolvedValue(undefined),
    };
    const moduleRef = { get: jest.fn(() => projector) };
    let hooked: GarageOpexService;

    beforeEach(() => {
      jest.clearAllMocks();
      hooked = new GarageOpexService(opexRepo, moduleRef as never);
    });

    it('tạo, sửa, lặp tháng và xóa đều gọi cổng sau khi ghi', async () => {
      await hooked.create({
        periodYear: 2026,
        periodMonth: 8,
        categoryKey: 'KHAC',
        categoryName: 'Khác',
        amount: 1,
      } as never);
      expect(projector.projectIds).toHaveBeenLastCalledWith(['uuid-new']);

      await hooked.update('uuid-1', { amount: 2 } as never);
      expect(projector.projectIds).toHaveBeenLastCalledWith(['uuid-1']);

      opexRepo.findOne = jest
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(where.id ? { ...mockOpexItems[0] } : null),
        );
      await hooked.applyRecurring('uuid-1', {
        applyScope: 'this_and_future',
        untilYear: 2026,
        untilMonth: 10,
      } as never);
      expect(projector.projectIds).toHaveBeenLastCalledWith([
        'uuid-1',
        'uuid-new',
        'uuid-new',
      ]);

      await hooked.delete('uuid-1');
      expect(projector.removeIds).toHaveBeenCalledWith(['uuid-1']);
    });

    it('cổng lỗi không làm hỏng thao tác V1', async () => {
      projector.projectIds.mockRejectedValueOnce(new Error('v2 down'));
      await expect(
        hooked.update('uuid-1', { amount: 3 } as never),
      ).resolves.toMatchObject({ id: 'uuid-1' });
    });

    it('không có ModuleRef (spec cũ) thì bỏ qua', async () => {
      await service.update('uuid-1', { amount: 4 } as never);
      expect(projector.projectIds).not.toHaveBeenCalled();
    });
  });
});
