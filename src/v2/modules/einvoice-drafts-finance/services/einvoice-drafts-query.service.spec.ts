import { EinvoiceDraftStatus } from '@/v2/core/engines/sinvoice';
import { EinvoiceDraftsQueryService } from './einvoice-drafts-query.service';

const row = (over: object) => ({
  id: 'd1',
  documentType: 'MANUAL',
  documentId: 'x',
  documentCode: 'HDN-1',
  branchId: null,
  status: EinvoiceDraftStatus.SENT,
  supplierTaxCode: '0100109106',
  invoiceSeries: 'C26TWK',
  invoiceNo: null,
  totalAmountWithTax: '1080.00',
  requestPayload: null,
  createdAt: new Date('2026-12-22T00:00:00Z'),
  extraData: {},
  ...over,
});

function setup(rows: object[], invoices: object[] = []) {
  const qb: Record<string, jest.Mock> = {};
  for (const k of [
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
  ])
    qb[k] = jest.fn(() => qb);
  qb.getManyAndCount = jest.fn(() => Promise.resolve([rows, rows.length]));
  const find = jest.fn((_o: object) => Promise.resolve(invoices));
  const service = new EinvoiceDraftsQueryService(
    { createQueryBuilder: () => qb } as never,
    { find } as never,
  );
  return { service, qb, find };
}

describe('EinvoiceDraftsQueryService', () => {
  it('lọc theo chi nhánh, trạng thái, loại chứng từ và phân trang', async () => {
    const { service, qb, find } = setup([
      row({ extraData: { manualInput: { note: 'n' } } }),
      row({ id: 'd2', documentType: 'GARAGE_CASE' }),
    ]);
    const r = await service.findAll('b1', {
      page: 2,
      pageSize: 10,
      status: EinvoiceDraftStatus.SENT,
      documentType: 'MANUAL',
    });
    expect(qb.andWhere.mock.calls).toEqual([
      ['d.branch_id = :branchId', { branchId: 'b1' }],
      ['d.status = :status', { status: 'SENT' }],
      ['d.document_type = :documentType', { documentType: 'MANUAL' }],
    ]);
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(r.pagination).toMatchObject({ page: 2, pageSize: 10, total: 2 });
    expect(r.items.map((i) => i.manual)).toEqual([{ note: 'n' }, null]);
    expect(find).not.toHaveBeenCalled();
  });

  it('nối nháp đã phát hành với hóa đơn đồng bộ theo MST, ký hiệu, số', async () => {
    const issued = { status: EinvoiceDraftStatus.ISSUED };
    const { service, find } = setup(
      [
        row({ ...issued, invoiceNo: 'C26TWK0002315' }),
        row({ ...issued, id: 'd2', invoiceNo: 'C26TWK9' }),
      ],
      [
        {
          id: 'inv-khac',
          sellerTaxCode: '0100109106',
          serialNo: 'C26TXX',
          invoiceNoNormalized: '9',
        },
        {
          id: 'inv',
          sellerTaxCode: '0100109106',
          serialNo: 'C26TWK',
          invoiceNoNormalized: '2315',
        },
      ],
    );
    const r = await service.findAll(undefined, {});
    expect(r.items.map((i) => i.financeInvoiceId)).toEqual(['inv', null]);
    expect(find.mock.calls[0][0]).toMatchObject({
      where: { direction: 'OUT', isDeleted: false },
    });
  });
});
