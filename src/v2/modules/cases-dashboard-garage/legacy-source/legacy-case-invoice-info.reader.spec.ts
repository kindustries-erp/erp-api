import { loadLegacyCaseInvoiceInfo } from './legacy-case-invoice-info.reader';

describe('loadLegacyCaseInvoiceInfo', () => {
  it('không có phiếu thì không truy vấn', async () => {
    const m = { query: jest.fn() };
    await expect(loadLegacyCaseInvoiceInfo(m as never, [])).resolves.toEqual(
      new Map(),
    );
    expect(m.query).not.toHaveBeenCalled();
  });

  it('gộp VAT và hóa đơn đầu ra theo phiếu, tham số hóa, bỏ id trùng', async () => {
    const m = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          {
            case_id: 'c1',
            vat_total: '800',
            vat_kh: null,
            vat_bh: '500',
            insurance_car: true,
          },
          {
            case_id: 'c2',
            vat_total: null,
            vat_kh: null,
            vat_bh: null,
            insurance_car: null,
          },
        ])
        .mockResolvedValueOnce([
          {
            case_id: 'c1',
            invoice_id: 'i1',
            invoice_no: '12',
            buyer_name: ' PVI ',
            buyer_tax_code: null,
            total_amount: '5400',
          },
          { case_id: 'cx', invoice_id: 'i9' },
        ]),
    };
    const out = await loadLegacyCaseInvoiceInfo(m as never, ['c1', 'c2', 'c1']);
    expect(m.query.mock.calls[0][1]).toEqual([['c1', 'c2']]);
    expect(m.query.mock.calls[1][0]).toContain(`l."linkType" = 'OUT'`);
    expect(out.get('c1')).toEqual({
      vatTotal: 800,
      vatCustomer: 0,
      vatInsurer: 500,
      insuranceCar: true,
      invoices: [
        {
          invoiceId: 'i1',
          invoiceNo: '12',
          buyerName: 'PVI',
          buyerTaxCode: '',
          totalAmount: 5400,
        },
      ],
    });
    expect(out.get('c2')).toMatchObject({ insuranceCar: false, invoices: [] });
    expect(out.has('cx')).toBe(false);
  });
});
