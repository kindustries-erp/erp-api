import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { KgaraCaseListQueryService } from './kgara-case-list-query.service';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { KgaraCaseLinkedInvoice } from '../entities/kgara_case_linked_invoice.entity';
import { KgaraSuppliersDebtQueryEngine } from './engines/kgara-suppliers-debt-query.engine';

describe('KgaraCaseListQueryService - Cumulative & Totals Calculation', () => {
  let service: KgaraCaseListQueryService;

  const mockTotalsRaw = {
    totalRevenue: '208517400',
    totalCost: '137189800',
    totalPayable: '130000000',
    totalProfit: '71327600',
    totalReceivable: '1201871680',
    totalPaid: '0',
    totalBalance: '1201871680',
  };

  const mockQueryBuilder: any = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoinAndMapOne: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    clone: jest.fn(),
    getManyAndCount: jest.fn(),
    getRawOne: jest.fn().mockResolvedValue(mockTotalsRaw),
    getRawMany: jest.fn(),
    expressionMap: {
      orderBys: {},
      selects: [],
    },
  };

  mockQueryBuilder.clone.mockReturnValue(mockQueryBuilder);

  // Tổng còn phải trả lấy từ Dashboard công nợ NCC (cùng phạm vi, sàn 0 theo vụ việc).
  const mockSuppliersDebtEngine = {
    getSuppliersDebt: jest.fn().mockResolvedValue({
      summary: {
        totalCost: 114593300,
        totalPaid: 13992160,
        totalBalance: 101501300,
      },
    }),
  };

  const mockCaseRepo = {
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
  };

  const mockSettlementRepo = {
    manager: { query: jest.fn().mockResolvedValue([]) },
    createQueryBuilder: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([]),
    }),
  };

  const mockLinkedInvoiceRepo = {
    manager: { query: jest.fn().mockResolvedValue([{ id: 'oj-1' }]) },
    createQueryBuilder: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([]),
    }),
  };

  const mockDataSource = {
    getRepository: jest.fn().mockReturnValue({
      find: jest.fn().mockResolvedValue([]),
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        KgaraCaseListQueryService,
        {
          provide: getRepositoryToken(KgaraCase),
          useValue: mockCaseRepo,
        },
        {
          provide: getRepositoryToken(KgaraGrossProfit),
          useValue: {},
        },
        {
          provide: getRepositoryToken(KgaraCaseSettlement),
          useValue: mockSettlementRepo,
        },
        {
          provide: getRepositoryToken(KgaraCaseLinkedInvoice),
          useValue: mockLinkedInvoiceRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: KgaraSuppliersDebtQueryEngine,
          useValue: mockSuppliersDebtEngine,
        },
      ],
    }).compile();

    service = module.get<KgaraCaseListQueryService>(KgaraCaseListQueryService);
    jest.clearAllMocks();
    mockQueryBuilder.clone.mockReturnValue(mockQueryBuilder);
  });

  it('Page 1: should calculate cumulative sums directly from enriched page data without including tienCoThue into revenue', async () => {
    // 2 cases: row 1 có doanhThu, row 2 chưa có doanhThu (chỉ có tienCoThue)
    const page1Data = [
      {
        id: 'case-1',
        soChungTu: 'PDV-001',
        doanhThu: 133445000,
        chiPhi: 81784900,
        loiNhuan: 51660100,
        tienCoThue: 575953840,
        tienDaThanhToan: 0,
        tienConPhaiThanhToan: 575953840,
      },
      {
        id: 'case-2',
        soChungTu: 'PDV-002',
        doanhThu: null, // Chưa có doanh thu
        chiPhi: null,
        loiNhuan: null,
        tienCoThue: 8550000, // Tiền có thuế KHÔNG được tính vào doanh thu
        tienDaThanhToan: 0,
        tienConPhaiThanhToan: 8550000,
      },
    ];

    mockQueryBuilder.getManyAndCount.mockResolvedValue([page1Data, 50]);

    const res = await service.findCases({ page: 1, pageSize: 20 });

    // cumulativeRevenue của Trang 1 chỉ là 133.445.000, không bị cộng 8.550.000 của tienCoThue
    expect(res.totals.cumulativeRevenue).toBe(133445000);
    expect(res.totals.cumulativeCost).toBe(81784900);
    expect(res.totals.cumulativeProfit).toBe(51660100);
    expect(res.totals.cumulativeReceivable).toBe(575953840 + 8550000);
  });

  it('V1 trả nguyên cột hãng/dòng xe và năm sản xuất của entity', async () => {
    mockQueryBuilder.getManyAndCount.mockResolvedValue([
      [
        {
          id: 'case-v',
          soChungTu: 'PDV-010',
          hangXeName: 'Isuzu',
          dongXeName: 'Hi-lander',
          namSanXuat: 2019,
          tienCoThue: 0,
          tienDaThanhToan: 0,
        },
      ],
      1,
    ]);

    const res = await service.findCases({ page: 1, pageSize: 20 });

    expect(res.data[0]).toMatchObject({
      hangXeName: 'Isuzu',
      dongXeName: 'Hi-lander',
      namSanXuat: 2019,
    });
  });

  it('V1 trả ojHasInvoice: true/false cho phiếu OJ, null cho phiếu khác', async () => {
    mockQueryBuilder.getManyAndCount.mockResolvedValue([
      [
        { id: 'oj-1', classification: 'OJ' },
        { id: 'oj-2', classification: 'OJ' },
        { id: 'sc-1', classification: 'SUA_CHUA_CHUNG' },
      ],
      3,
    ]);

    const res = await service.findCases({ page: 1, pageSize: 20 });

    expect(res.data.map((r: any) => r.ojHasInvoice)).toEqual([
      true,
      false,
      null,
    ]);
    expect(mockLinkedInvoiceRepo.manager.query.mock.calls[0][1]).toEqual([
      ['oj-1', 'oj-2'],
    ]);
  });

  it('Page 2: should query cumulative rows and correctly accumulate without fallback to tien_co_thue', async () => {
    const page2Data = [
      {
        id: 'case-3',
        soChungTu: 'PDV-003',
        doanhThu: 75072400,
        chiPhi: 55404900,
        loiNhuan: 19667500,
        tienCoThue: 76678920,
        tienDaThanhToan: 0,
        tienConPhaiThanhToan: 76678920,
      },
    ];

    mockQueryBuilder.getManyAndCount.mockResolvedValue([page2Data, 50]);

    // Giả lập cumRows trả về từ cumQb cho 2 trang (Trang 1 + Trang 2)
    mockQueryBuilder.getRawMany.mockResolvedValue([
      {
        rev: '133445000',
        cost: '81784900',
        profit: '51660100',
        receivable: '575953840',
        paid: '0',
        balance: '575953840',
      },
      {
        rev: '0',
        cost: '0',
        profit: '0',
        receivable: '8550000',
        paid: '0',
        balance: '8550000',
      }, // Case chưa hoàn thành
      {
        rev: '75072400',
        cost: '55404900',
        profit: '19667500',
        receivable: '76678920',
        paid: '0',
        balance: '76678920',
      },
    ]);

    const res = await service.findCases({ page: 2, pageSize: 20 });

    // Lũy kế T1 -> T2 = 133.445.000 + 75.072.400 = 208.517.400
    expect(res.totals.cumulativeRevenue).toBe(208517400);
    expect(res.totals.cumulativeCost).toBe(81784900 + 55404900);
    expect(res.totals.cumulativeProfit).toBe(51660100 + 19667500);
  });

  it('trang giữa: lũy kế còn phải trả đã trừ số đã chi, sàn 0 theo từng vụ việc', async () => {
    mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 50]);
    mockQueryBuilder.getRawMany.mockResolvedValue([
      { payable: '1000', paidCost: '400' },
      { payable: '500', paidCost: '900' }, // trả dư không bù vụ khác
      { payable: '300', paidCost: '0' },
    ]);

    const res = await service.findCases({ page: 2, pageSize: 20 });

    expect(res.totals.cumulativeRemainingPayable).toBe(900);
    expect(res.totals.cumulativePayable).toBe(1800);
    expect(res.totals.grandTotalPayable).toBe(130000000);
  });

  it('trang 1: đã chi gồm hoa hồng đã trả, còn phải trả sàn 0 theo từng vụ việc', async () => {
    mockQueryBuilder.getManyAndCount.mockResolvedValue([
      [
        {
          id: 'a',
          soChungTu: 'A',
          chiPhi: 1000,
          tinhTrangDichVu: 3,
          rawData: { TienFeedback: 200 },
        },
        { id: 'b', soChungTu: 'B', chiPhi: 500 },
      ],
      2,
    ]);
    mockSettlementRepo.manager.query.mockResolvedValueOnce([
      { caseId: 'b', commissionPaid: '900', supplierExcess: '0' },
    ]);

    const res = await service.findCases({ page: 1, pageSize: 20 });

    expect(res.data.map((row) => row.tienDaChi)).toEqual([0, 900]);
    expect(res.totals.cumulativeRemainingPayable).toBe(1000);
    // Chi phí hiển thị gồm HH chung (1200 + 500), tổng phải trả thì không
    expect(res.totals.cumulativeCost).toBe(1700);
    expect(res.totals.cumulativePayable).toBe(1500);
  });
});
