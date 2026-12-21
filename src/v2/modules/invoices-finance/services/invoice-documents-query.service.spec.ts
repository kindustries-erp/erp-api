import { NotFoundException } from '@nestjs/common';

import { InvoiceDocumentsQueryService } from './invoice-documents-query.service';

const setup = (found: object | null = { id: 'i1' }) => {
  const invoices = { findById: jest.fn(async () => found) };
  const journal = { findLiveBySource: jest.fn(async () => null) };
  const graph = { nodes: [], edges: [] };
  const graphs = { build: jest.fn(async () => graph) };
  const service = new InvoiceDocumentsQueryService(
    invoices as any,
    journal as any,
    graphs as any,
  );
  return { service, journal, graphs, graph };
};

describe('InvoiceDocumentsQueryService', () => {
  it('bút toán theo nguồn INVOICE, chưa hạch toán trả null', async () => {
    const { service, journal } = setup();
    await expect(service.journalEntry('i1')).resolves.toBeNull();
    expect(journal.findLiveBySource).toHaveBeenCalledWith('INVOICE', 'i1');
  });

  it('sơ đồ chứng từ luôn kèm người dùng để che dữ liệu', async () => {
    const { service, graphs, graph } = setup();
    await expect(service.traceabilityGraph('i1', 'u1')).resolves.toBe(graph);
    expect(graphs.build).toHaveBeenCalledWith('INVOICE', 'i1', 'u1');
  });

  it('hóa đơn không tồn tại hoặc đã xóa: 404, không đọc chứng từ', async () => {
    const { service, journal, graphs } = setup(null);
    await expect(service.journalEntry('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.traceabilityGraph('x', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(journal.findLiveBySource).not.toHaveBeenCalled();
    expect(graphs.build).not.toHaveBeenCalled();
  });
});
