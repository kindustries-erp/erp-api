import {
  einvoiceTransactionUuid,
  readEinvoiceLookup,
} from './einvoice-lookup.helper';

describe('einvoiceTransactionUuid', () => {
  it('≤ 36 ký tự, có vai trò, lần thử, đuôi ngẫu nhiên', () => {
    expect(einvoiceTransactionUuid('GR-PDV-0123', 'BH', 2, 'ab12cd34')).toBe(
      'GR-PDV-0123-BH2-ab12cd',
    );
    const long = einvoiceTransactionUuid('X'.repeat(60), 'KH', 1, 'z9');
    expect(long.length).toBe(36);
    expect(long.endsWith('-KH1-z9')).toBe(true);
  });
});

describe('readEinvoiceLookup', () => {
  it('rỗng = MISSING, nháp = DRAFT, có số = ISSUED', () => {
    expect(readEinvoiceLookup([], 'C26TBV')).toEqual({ kind: 'MISSING' });
    expect(
      readEinvoiceLookup(
        [
          {
            supplierTaxCode: 'x',
            invoiceNo: 'C26TBV',
            reservationCode: null,
            issueDate: 1,
            status: 'Hóa đơn gốc nháp',
          },
        ],
        'C26TBV',
      ),
    ).toEqual({ kind: 'DRAFT' });
    expect(
      readEinvoiceLookup(
        [
          {
            supplierTaxCode: 'x',
            invoiceNo: 'C26TBV12',
            reservationCode: 'OKM',
            issueDate: 1797826257000,
            status: 'Hóa đơn gốc',
          },
        ],
        'C26TBV',
      ),
    ).toEqual({
      kind: 'ISSUED',
      invoiceNo: 'C26TBV12',
      reservationCode: 'OKM',
      issuedAt: new Date(1797826257000),
    });
  });
});
