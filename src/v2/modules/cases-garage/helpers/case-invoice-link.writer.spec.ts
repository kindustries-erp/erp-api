import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  deleteCaseInvoiceLink,
  insertCaseInvoiceLinks,
} from './case-invoice-link.writer';

function mgr(invoices: unknown[], existing: unknown[] = []) {
  return {
    query: jest.fn().mockResolvedValue(invoices),
    find: jest.fn().mockResolvedValue(existing),
    create: jest.fn((_e: unknown, v: object) => ({ ...v })),
    save: jest.fn((_e: unknown, v: object) =>
      Promise.resolve({ id: 'l1', createdAt: null, updatedAt: null, ...v }),
    ),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
}
const inv = (id: string, direction = 'OUT', isDeleted = false) => ({
  id,
  direction,
  isDeleted,
});

describe('case-invoice-link.writer', () => {
  it('gắn hóa đơn, mặc định OUT, đọc finance_invoices', async () => {
    const m = mgr([inv('i1')]);
    const r = await insertCaseInvoiceLinks(m as never, 'c1', [
      { invoiceId: 'i1' },
      { invoiceId: 'i1' },
    ]);
    expect(m.query.mock.calls[0][0]).toContain('finance_invoices');
    expect(r.created).toHaveLength(1);
    expect(r.created[0]).toMatchObject({
      caseDbId: 'c1',
      invoiceId: 'i1',
      linkType: 'OUT',
      grossProfitId: null,
    });
  });

  it('bỏ qua hóa đơn đã gắn', async () => {
    const m = mgr([inv('i1')], [{ id: 'x', invoiceId: 'i1' }]);
    const r = await insertCaseInvoiceLinks(m as never, 'c1', [
      { invoiceId: 'i1' },
    ]);
    expect(r).toEqual({ created: [], skippedInvoiceIds: ['i1'] });
    expect(m.save).not.toHaveBeenCalled();
  });

  it('chặn hóa đơn thiếu, đã xóa hoặc sai chiều', async () => {
    await expect(
      insertCaseInvoiceLinks(mgr([]) as never, 'c1', [{ invoiceId: 'i1' }]),
    ).rejects.toThrow(BadRequestException);
    await expect(
      insertCaseInvoiceLinks(mgr([inv('i1', 'OUT', true)]) as never, 'c1', [
        { invoiceId: 'i1' },
      ]),
    ).rejects.toThrow(BadRequestException);
    await expect(
      insertCaseInvoiceLinks(mgr([inv('i1', 'IN')]) as never, 'c1', [
        { invoiceId: 'i1' },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('gỡ liên kết: 404 khi không có dòng', async () => {
    const m = mgr([]);
    m.delete.mockResolvedValue({ affected: 0 });
    await expect(deleteCaseInvoiceLink(m as never, 'c1', 'l1')).rejects.toThrow(
      NotFoundException,
    );
  });
});
