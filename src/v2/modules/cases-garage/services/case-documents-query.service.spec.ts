import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CaseDocumentsQueryService } from './case-documents-query.service';

const item = {
  id: 'c1',
  totalAmountWithTax: 1000,
  paidAmount: 0,
  outstandingAmount: 1000,
  revenue: null,
  cost: null,
  profit: null,
};

const setup = () => {
  const detail = { findById: jest.fn().mockResolvedValue(item) };
  const legacy = { linkedInvoices: jest.fn().mockResolvedValue([]) };
  const traceability = {
    getGarageCaseTraceabilityGraph: jest.fn().mockResolvedValue({
      rootId: 'c1',
      rootType: 'GARAGE_CASE',
      nodes: [{ id: 'c1', docType: 'GARAGE_CASE', amount: 5, metadata: {} }],
      edges: [],
      summary: { totalAmount: 5, totalNetOffAmount: 0, matchRatio: 0 },
    }),
  };
  const service = new CaseDocumentsQueryService(
    detail as never,
    legacy as never,
    traceability as never,
  );
  return { detail, legacy, traceability, service };
};

describe('CaseDocumentsQueryService', () => {
  it('trả danh sách hóa đơn kèm phân trang, kể cả khi rỗng', async () => {
    const { service, detail } = setup();
    await expect(service.linkedInvoices('b1', 'c1')).resolves.toMatchObject({
      items: [],
      pagination: { total: 0 },
    });
    expect(detail.findById).toHaveBeenCalledWith('b1', 'c1');
  });

  it('truyền user id cho service sơ đồ và thay số nút gốc', async () => {
    const { service, traceability } = setup();
    const graph = await service.traceabilityGraph('b1', 'c1', 'u1');
    expect(traceability.getGarageCaseTraceabilityGraph).toHaveBeenCalledWith(
      'c1',
      { sub: 'u1' },
    );
    expect(graph.nodes[0].amount).toBe(1000);
    expect(graph.summary.totalAmount).toBe(1000);
  });

  it('thiếu user id thì từ chối, không gọi service sơ đồ', async () => {
    const { service, traceability } = setup();
    await expect(
      service.traceabilityGraph('b1', 'c1', undefined),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(traceability.getGarageCaseTraceabilityGraph).not.toHaveBeenCalled();
  });

  it('vụ việc ngoài quyền thì không đọc chứng từ', async () => {
    const { service, detail, legacy, traceability } = setup();
    detail.findById.mockRejectedValue(new NotFoundException());
    await expect(service.linkedInvoices('b2', 'c1')).rejects.toThrow();
    await expect(service.traceabilityGraph('b2', 'c1', 'u1')).rejects.toThrow();
    expect(legacy.linkedInvoices).not.toHaveBeenCalled();
    expect(traceability.getGarageCaseTraceabilityGraph).not.toHaveBeenCalled();
  });
});
