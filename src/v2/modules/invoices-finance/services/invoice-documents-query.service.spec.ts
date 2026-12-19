import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { InvoiceDocumentsQueryService } from './invoice-documents-query.service';

const setup = (found: object | null = { id: 'i1' }) => {
  const invoices = { findById: jest.fn(async () => found) };
  const journal = { findLiveBySource: jest.fn(async () => null) };
  const graph = { nodes: [], edges: [] };
  const traceability = {
    getInvoiceTraceabilityGraph: jest.fn(async () => graph),
  };
  const service = new InvoiceDocumentsQueryService(
    invoices as any,
    journal as any,
    traceability as any,
  );
  return { service, journal, traceability, graph };
};

describe('InvoiceDocumentsQueryService', () => {
  it('bút toán theo nguồn INVOICE, chưa hạch toán trả null', async () => {
    const { service, journal } = setup();
    await expect(service.journalEntry('i1')).resolves.toBeNull();
    expect(journal.findLiveBySource).toHaveBeenCalledWith('INVOICE', 'i1');
  });

  it('sơ đồ chứng từ luôn kèm người dùng để che dữ liệu', async () => {
    const { service, traceability, graph } = setup();
    await expect(service.traceabilityGraph('i1', 'u1')).resolves.toBe(graph);
    expect(traceability.getInvoiceTraceabilityGraph).toHaveBeenCalledWith(
      'i1',
      { sub: 'u1' },
    );
    await expect(
      service.traceabilityGraph('i1', undefined),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('hóa đơn không tồn tại hoặc đã xóa: 404, không đọc chứng từ', async () => {
    const { service, journal, traceability } = setup(null);
    await expect(service.journalEntry('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.traceabilityGraph('x', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(journal.findLiveBySource).not.toHaveBeenCalled();
    expect(traceability.getInvoiceTraceabilityGraph).not.toHaveBeenCalled();
  });
});
