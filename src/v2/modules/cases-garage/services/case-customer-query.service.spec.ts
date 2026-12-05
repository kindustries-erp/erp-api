import { NotFoundException } from '@nestjs/common';
import { CaseStatus } from '../entities/case-garage.enums';
import { CaseCustomerQueryService } from './case-customer-query.service';

describe('CaseCustomerQueryService', () => {
  const current = {
    id: 'c1',
    accountKey: 'OJ',
    customerCode: 'KHA-1',
    customerName: 'Khách A',
  };
  const rows = [
    {
      id: 'c1',
      status: CaseStatus.COMPLETED,
      completedAt: new Date('2026-11-01T00:00:00Z'),
      totalAmountWithTax: '500.00',
      excludeFromDebt: false,
      excludeFromReports: false,
    },
    {
      id: 'c2',
      status: CaseStatus.QUOTED,
      completedAt: null,
      totalAmountWithTax: '900.00',
      excludeFromDebt: false,
      excludeFromReports: false,
    },
  ];
  const page = { items: [], pagination: { total: 2 }, summaries: {} };
  const cases = { findOne: jest.fn() };
  const qb = {
    select: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(rows),
  };
  const list = {
    findPage: jest.fn().mockResolvedValue(page),
    baseQuery: jest.fn().mockReturnValue(qb),
  };
  const enrichment = {
    settlementSums: jest
      .fn()
      .mockResolvedValue(new Map([['c1', { receipts: 200, payments: 0 }]])),
  };
  const service = new CaseCustomerQueryService(
    cases as never,
    list as never,
    enrichment as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    cases.findOne.mockResolvedValue(current);
  });

  it('khách xác định theo cả tài khoản và mã; bộ lọc bảng không áp cho thẻ tổng', async () => {
    const out = await service.findByCase('b1', 'c1', {
      page: 2,
      search: 'abc',
    });
    const customerScope = { accountKey: 'OJ', customerCode: 'KHA-1' };
    expect(list.findPage).toHaveBeenCalledWith({
      page: 2,
      search: 'abc',
      branchId: 'b1',
      customerScope,
    });
    expect(list.baseQuery).toHaveBeenCalledWith({
      branchId: 'b1',
      customerScope,
    });
    expect(out.extraData.customer).toEqual({
      accountKey: 'OJ',
      code: 'KHA-1',
      name: 'Khách A',
      caseCount: 2,
    });
    expect(out.extraData.debt).toMatchObject({
      caseCount: 1,
      totalReceivable: 500,
      collected: 200,
      outstanding: 300,
      recoveryRate: 40,
    });
  });

  it('kiểm chi nhánh và xóa mềm của phiếu đang mở; không thấy thì 404, không truy vấn tiếp', async () => {
    cases.findOne.mockResolvedValue(null);
    await expect(service.findByCase('b2', 'c1', {})).rejects.toThrow(
      NotFoundException,
    );
    expect(cases.findOne.mock.calls[0][0].where).toMatchObject({
      id: 'c1',
      branchId: 'b2',
      isDeleted: false,
    });
    expect(list.findPage).not.toHaveBeenCalled();
  });

  it.each([null, '   '])(
    'mã khách trống (%j) thì chỉ lấy chính phiếu đang mở',
    async (customerCode) => {
      cases.findOne.mockResolvedValue({ ...current, customerCode });
      const out = await service.findByCase(undefined, 'c1', {});
      expect(list.baseQuery).toHaveBeenCalledWith({
        branchId: undefined,
        customerScope: { caseId: 'c1' },
      });
      expect(out.extraData.customer.code).toBeNull();
    },
  );
  it('khách garage: lọc theo customer_id ở mọi chi nhánh, trả cùng dạng response', async () => {
    const out = await service.findByGarageCustomer(
      { id: 'g1', code: 'KHG-0001', name: 'An' },
      { page: 1 },
    );
    const customerScope = { garageCustomerId: 'g1' };
    expect(list.findPage).toHaveBeenCalledWith({
      page: 1,
      branchId: undefined,
      customerScope,
    });
    expect(list.baseQuery).toHaveBeenCalledWith({
      branchId: undefined,
      customerScope,
    });
    expect(out.extraData.customer).toEqual({
      accountKey: '',
      code: 'KHG-0001',
      name: 'An',
      caseCount: 2,
    });
    expect(cases.findOne).not.toHaveBeenCalled();
  });
});
