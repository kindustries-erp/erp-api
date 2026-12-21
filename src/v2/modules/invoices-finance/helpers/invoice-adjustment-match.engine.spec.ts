import {
  type OriginalInvoice,
  type PendingAdjustment,
  suggestMatches,
} from './invoice-adjustment-match.engine';

const pending = (over: Partial<PendingAdjustment> = {}): PendingAdjustment => ({
  id: 'a1',
  direction: 'IN',
  sellerTaxCode: '0100',
  partnerTaxCode: '0100',
  invoiceDate: '2026-08-10',
  totalAmount: -100,
  lines: [],
  reference: null,
  ...over,
});
const original = (over: Partial<OriginalInvoice> = {}): OriginalInvoice => ({
  id: 'o1',
  direction: 'IN',
  sellerTaxCode: '0100',
  partnerTaxCode: '0100',
  invoiceDate: '2026-08-01',
  totalAmount: 100,
  effectiveAmount: 100,
  lines: [],
  invoiceNo: '10',
  serial: 'C26TAA',
  adjusted: true,
  hasMatches: false,
  ...over,
});
const brief = (p: PendingAdjustment[], o: OriginalInvoice[]) =>
  suggestMatches(p, o).map((s) => [s.originalId, s.basis ?? s.reason]);

describe('suggestMatches', () => {
  it('nêu số gốc: đúng số, ký hiệu; chọn năm gần nhất', () => {
    const ref = pending({
      reference: { invoiceNo: '10', serial: 'C26TAA' },
      totalAmount: -30,
    });
    expect(
      brief(
        [ref],
        [
          original({ id: 'old', invoiceDate: '2025-08-01' }),
          original({ adjusted: false }),
          original({ id: 'x', serial: 'C25TAA', invoiceDate: '2026-08-05' }),
        ],
      ),
    ).toEqual([['o1', 'REFERENCE']]);
  });

  it('nhiều hóa đơn cùng nêu một gốc, tổng giảm không được vượt giá trị gốc', () => {
    const reference = { invoiceNo: '10', serial: '' };
    expect(
      brief(
        [
          pending({ reference, totalAmount: -60 }),
          pending({ id: 'a2', reference, totalAmount: -40 }),
          pending({ id: 'a3', reference, totalAmount: -1 }),
        ],
        [original()],
      ),
    ).toEqual([
      ['o1', 'REFERENCE'],
      ['o1', 'REFERENCE'],
      [null, 'NOT_FOUND'],
    ]);
  });

  it('số gốc không có trong hệ thống thì không đoán theo số tiền', () => {
    const ref = pending({ reference: { invoiceNo: '99', serial: '' } });
    expect(brief([ref], [original()])).toEqual([[null, 'ORIGINAL_MISSING']]);
  });

  it('chỉ một hóa đơn cùng số tiền và không ai tranh', () => {
    expect(brief([pending()], [original()])).toEqual([['o1', 'UNIQUE']]);
  });

  it('nhiều hóa đơn cùng số tiền: nội dung dòng hàng trùng thì là duy nhất', () => {
    expect(
      brief(
        [pending({ lines: ['Cước tháng 7'] })],
        [
          original({ lines: ['Cước tháng 6'] }),
          original({ id: 'o2', lines: ['Cước tháng 7'] }),
        ],
      ),
    ).toEqual([['o2', 'UNIQUE']]);
  });

  it('hai hóa đơn tranh một gốc: cùng số tiền, mỗi gốc gợi ý một lần', () => {
    expect(brief([pending(), pending({ id: 'a2' })], [original()])).toEqual([
      ['o1', 'SAME_AMOUNT'],
      [null, 'NOT_FOUND'],
    ]);
  });

  it.each([
    ['khác chiều', { direction: 'OUT' }],
    ['khác người bán', { sellerTaxCode: '0999' }],
    ['khác đối tác', { partnerTaxCode: '0999' }],
    ['lập sau', { invoiceDate: '2026-09-01' }],
    ['chưa bị điều chỉnh', { adjusted: false }],
    ['đã có lần ghép', { hasMatches: true }],
    ['khác số tiền', { totalAmount: 101 }],
  ])('không gợi ý theo số tiền khi %s', (_name, over) =>
    expect(brief([pending()], [original(over)])).toEqual([[null, 'NOT_FOUND']]),
  );

  it('điều chỉnh tăng không nêu số gốc thì không gợi ý', () => {
    expect(brief([pending({ totalAmount: 100 })], [original()])).toEqual([
      [null, 'NOT_FOUND'],
    ]);
  });
});
