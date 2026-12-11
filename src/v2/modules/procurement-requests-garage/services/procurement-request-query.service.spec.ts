import { Brackets } from 'typeorm';
import { applyListSummaries } from '@/common/utils/table-query';
import { GarageProcurementRequestQueryService } from './procurement-request-query.service';

jest.mock('@/common/utils/table-query', () => {
  const actual = jest.requireActual('@/common/utils/table-query');
  return { ...actual, applyListSummaries: jest.fn() };
});

describe('GarageProcurementRequestQueryService', () => {
  let service: GarageProcurementRequestQueryService;
  let headersRepo: any;
  let ordersRepo: any;
  let qb: any;

  beforeEach(() => {
    const aggregate: any = {
      orderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ estimatedTotal: 7500000 }),
    };
    qb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      clone: jest.fn().mockReturnValue(aggregate),
      getManyAndCount: jest.fn().mockResolvedValue([
        [
          {
            id: 'req-1',
            requestNo: 'DNM-2026-001',
            title: 'Mua phụ tùng phanh',
            status: 'PENDING_APPROVAL',
            branchId: 'b-1',
          },
        ],
        1,
      ]),
    };

    const countRepo = (rows: unknown[]) => {
      const counter: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue(rows),
      };
      return { createQueryBuilder: jest.fn().mockReturnValue(counter) };
    };

    headersRepo = {
      manager: {
        getRepository: () => countRepo([{ id: 'req-1', count: '2' }]),
      },
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      findAndCount: jest.fn(),
      findOne: jest.fn(),
    };

    // Subquery PO: chỉ cần getQuery/getParameters để ghép EXISTS
    const subQb: any = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getQuery: jest.fn().mockReturnValue('SELECT 1 FROM proc_orders_garage o'),
      getParameters: jest.fn().mockReturnValue({}),
    };
    ordersRepo = { createQueryBuilder: jest.fn().mockReturnValue(subQb) };

    service = new GarageProcurementRequestQueryService(
      headersRepo,
      countRepo([{ id: 'req-1', count: '3' }]) as any,
      {} as any,
      ordersRepo,
    );
  });

  it('áp dụng tìm kiếm từ khóa search trên requestNo, title, branchName', async () => {
    const result = await service.list({
      page: 1,
      pageSize: 20,
      search: 'phanh',
    });

    expect(headersRepo.createQueryBuilder).toHaveBeenCalledWith('h');
    expect(qb.where).toHaveBeenCalledWith('h.isDeleted = :deleted', {
      deleted: false,
    });
    expect(qb.andWhere).toHaveBeenCalledWith(expect.any(Brackets));
    expect(result.total).toBe(1);
    expect(result.rows[0].requestNo).toBe('DNM-2026-001');
  });

  it('lọc Đơn mua liên quan bằng EXISTS trên PO còn hiệu lực', async () => {
    await service.list({
      page: 1,
      pageSize: 20,
      column_filters: JSON.stringify({ relatedOrders: ['PO-0001'] }),
    } as never);

    expect(ordersRepo.createQueryBuilder).toHaveBeenCalledWith('o');
    expect(qb.andWhere).toHaveBeenCalledWith(
      'EXISTS (SELECT 1 FROM proc_orders_garage o)',
      {},
    );
  });

  it('deleted=only chỉ liệt kê đề nghị đã xóa mềm', async () => {
    await service.list({ page: 1, pageSize: 20, deleted: 'only' });

    expect(qb.where).toHaveBeenCalledWith('h.isDeleted = :deleted', {
      deleted: true,
    });
  });

  it('findColumnOptions áp dụng cùng điều kiện deleted với list', async () => {
    const spy = jest
      .spyOn(require('@/common/utils/table-query'), 'findTableColumnOptions')
      .mockResolvedValue({ items: [], total: 0, next: null } as any);

    await service.findColumnOptions(
      'status',
      undefined,
      1,
      20,
      undefined,
      'only',
    );

    expect(qb.where).toHaveBeenCalledWith('h.isDeleted = :deleted', {
      deleted: true,
    });
    spy.mockRestore();
  });

  it('gọi applyListSummaries với summary_keys, trước khi phân trang', async () => {
    const metric = {
      total: 7500000,
      pageSubtotal: 1200000,
      cumulative: 9000000,
    };
    (applyListSummaries as jest.Mock).mockResolvedValueOnce({
      estimatedTotal: metric,
    });

    const result = await service.list({
      page: 2,
      pageSize: 20,
      summary_keys: 'estimatedTotal,unknownKey',
    });

    expect(result.summaries).toEqual({ estimatedTotal: metric });
    expect(applyListSummaries).toHaveBeenCalledWith(
      qb,
      expect.objectContaining({
        keys: ['estimatedTotal', 'unknownKey'],
        page: 2,
        pageSize: 20,
        tieBreaker: 'h.id',
      }),
    );
    const summaryOrder = (applyListSummaries as jest.Mock).mock
      .invocationCallOrder[0];
    const skipOrder = qb.skip.mock.invocationCallOrder[0];
    expect(summaryOrder).toBeLessThan(skipOrder);
  });

  it('không có summary_keys thì summaries rỗng', async () => {
    (applyListSummaries as jest.Mock).mockResolvedValueOnce({});

    const result = await service.list({ page: 1, pageSize: 20 });

    expect(applyListSummaries).toHaveBeenCalledWith(
      qb,
      expect.objectContaining({ keys: [] }),
    );
    expect(result.summaries).toEqual({});
  });

  it('áp dụng lọc theo branchId và status trực tiếp', async () => {
    await service.list({
      branchId: 'b-1',
      status: 'PENDING_APPROVAL',
    });

    expect(qb.andWhere).toHaveBeenCalledWith('h.branchId = :branchId', {
      branchId: 'b-1',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('h.status = :status', {
      status: 'PENDING_APPROVAL',
    });
  });

  it('áp dụng lọc column_filters dạng JSON từ V2 Table', async () => {
    await service.list({
      column_filters: JSON.stringify({
        status: ['APPROVED', 'PENDING_APPROVAL'],
      }),
    });

    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('h.status IN'),
      expect.any(Object),
    );
  });

  it('áp dụng sắp xếp động theo sort', async () => {
    await service.list({
      sort: 'requestDate',
    });

    expect(qb.orderBy).toHaveBeenCalledWith('h.requestDate', 'ASC');
  });

  it('hỗ trợ gọi theo signature cũ (page, pageSize, branchId) để tương thích ngược', async () => {
    const result = await service.list(2, 50, 'b-legacy');

    expect(qb.skip).toHaveBeenCalledWith(50);
    expect(qb.take).toHaveBeenCalledWith(50);
    expect(qb.andWhere).toHaveBeenCalledWith('h.branchId = :branchId', {
      branchId: 'b-legacy',
    });
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(50);
  });

  it('gợi ý giá trị cho cột createdBy là email người tạo (không phải UUID)', async () => {
    const fakeQb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      clone: jest.fn(),
      select: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ total: '1' }),
      getRawMany: jest.fn().mockResolvedValue([{ value: 'nguoi.tao@x.vn' }]),
    };
    fakeQb.clone.mockReturnValue(fakeQb);
    headersRepo.createQueryBuilder.mockReturnValue(fakeQb);

    const result = await service.findColumnOptions(
      'createdBy',
      '',
      1,
      20,
      undefined,
    );

    expect(result.items).toEqual([
      {
        label: 'nguoi.tao@x.vn',
        value: 'nguoi.tao@x.vn',
      },
    ]);
    expect(fakeQb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('users_management'),
    );
  });

  it('findApprovalSnapshot: trả người duyệt và trạng thái của phiếu chưa xóa', async () => {
    headersRepo.findOne.mockResolvedValue({
      id: 'req-1',
      approverId: 'approver-1',
      status: 'PENDING_APPROVAL',
    });

    const snap = await service.findApprovalSnapshot('req-1');

    expect(headersRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'req-1', isDeleted: false },
    });
    expect(snap).toEqual({
      approverId: 'approver-1',
      status: 'PENDING_APPROVAL',
    });
  });

  it('findApprovalSnapshot: không tìm thấy phiếu thì trả null', async () => {
    headersRepo.findOne.mockResolvedValue(null);

    await expect(service.findApprovalSnapshot('missing')).resolves.toBeNull();
  });

  it('trả số dòng và số tệp của từng đề nghị trên trang', async () => {
    const result = await service.list({ page: 1, pageSize: 20 });
    expect(result.counts.get('req-1')).toEqual({
      attachmentCount: 2,
      lineCount: 3,
    });
  });
});
