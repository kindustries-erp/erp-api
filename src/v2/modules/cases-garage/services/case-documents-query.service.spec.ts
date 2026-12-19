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
  const reader = { root: jest.fn(), expand: jest.fn() };
  const graphs = {
    build: jest.fn().mockResolvedValue({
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
    graphs as never,
    reader as never,
  );
  return { detail, legacy, graphs, reader, service };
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

  it('dựng sơ đồ bằng bộ đọc V2 với user id và thay số nút gốc', async () => {
    const { service, graphs, reader } = setup();
    const graph = await service.traceabilityGraph('b1', 'c1', 'u1');
    expect(graphs.build).toHaveBeenCalledWith(reader, 'c1', 'u1');
    expect(graph.nodes[0].amount).toBe(1000);
    expect(graph.summary.totalAmount).toBe(1000);
  });

  it('lõi sơ đồ từ chối khi thiếu user id thì lỗi được giữ nguyên', async () => {
    const { service, graphs } = setup();
    graphs.build.mockRejectedValue(new ForbiddenException());
    await expect(
      service.traceabilityGraph('b1', 'c1', undefined),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(graphs.build).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      undefined,
    );
  });

  it('vụ việc ngoài quyền thì không đọc chứng từ', async () => {
    const { service, detail, legacy, graphs } = setup();
    detail.findById.mockRejectedValue(new NotFoundException());
    await expect(service.linkedInvoices('b2', 'c1')).rejects.toThrow();
    await expect(service.traceabilityGraph('b2', 'c1', 'u1')).rejects.toThrow();
    expect(legacy.linkedInvoices).not.toHaveBeenCalled();
    expect(graphs.build).not.toHaveBeenCalled();
  });
});
