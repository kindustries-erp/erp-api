import { EinvoiceDraftStatus } from '@/v2/core/engines/sinvoice';
import { EinvoiceDraftsFinanceService } from './einvoice-drafts-finance.service';

const row = (over: object) => ({
  id: 'd1',
  documentId: 'c1',
  buyerRole: 'CUSTOMER',
  buyerTaxCode: null,
  status: EinvoiceDraftStatus.SENT,
  invoiceNo: null,
  supplierTaxCode: '0100109106-509',
  createdAt: new Date('2026-12-22T04:00:00Z'),
  extraData: {},
  ...over,
});

describe('EinvoiceDraftsFinanceService.exportedByDocuments', () => {
  it('gom theo chứng từ; link thẳng nháp, link danh sách khi chưa có id, trang chủ khi đã phát hành', async () => {
    const find = jest.fn((_e: unknown, _o: { where: object }) =>
      Promise.resolve([
        row({ extraData: { sinvoiceInvoiceId: '99' } }),
        row({ buyerRole: 'INSURER', buyerTaxCode: '0102737963-038' }),
        row({
          documentId: 'c2',
          status: EinvoiceDraftStatus.ISSUED,
          invoiceNo: 'C26TWK15',
          extraData: { sinvoiceInvoiceId: '98' },
        }),
      ]),
    );
    const service = new EinvoiceDraftsFinanceService({
      manager: { find },
    } as never);
    const map = await service.exportedByDocuments('GARAGE_CASE', ['c1', 'c2']);
    expect(find.mock.calls[0][1].where).toMatchObject({
      documentType: 'GARAGE_CASE',
      isDeleted: false,
      status: { value: ['SENT', 'ISSUED'] },
    });
    expect(map.get('c1')).toEqual([
      expect.objectContaining({
        buyerRole: 'CUSTOMER',
        url: 'https://vinvoice.viettel.vn/invoice-management/99/invoice-draft-update',
      }),
      expect.objectContaining({
        buyerRole: 'INSURER',
        url: expect.stringContaining('buyerTaxCode.equals=0102737963-038'),
      }),
    ]);
    expect(map.get('c2')).toEqual([
      {
        buyerRole: 'CUSTOMER',
        status: 'ISSUED',
        invoiceNo: 'C26TWK15',
        url: 'https://vinvoice.viettel.vn/',
      },
    ]);
  });

  it('không có id thì không truy vấn', async () => {
    const find = jest.fn();
    const service = new EinvoiceDraftsFinanceService({
      manager: { find },
    } as never);
    expect((await service.exportedByDocuments('GARAGE_CASE', [])).size).toBe(0);
    expect(find).not.toHaveBeenCalled();
  });
});
