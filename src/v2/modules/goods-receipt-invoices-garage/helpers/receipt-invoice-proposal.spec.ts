import {
  type ProposalInvoiceLine,
  type ProposalReceiptLine,
  proposeInvoiceLines,
} from './receipt-invoice-proposal';

const receipt = (
  lineId: string,
  over: Partial<ProposalReceiptLine> = {},
): ProposalReceiptLine => ({
  lineId,
  itemCode: `PT-${lineId}`,
  itemName: `Món ${lineId}`,
  openQty: 10,
  unitCost: 50000,
  ...over,
});
const line = (
  invoiceItemId: string,
  over: Partial<ProposalInvoiceLine> = {},
): ProposalInvoiceLine => ({
  invoiceItemId,
  itemCode: null,
  knownCode: null,
  name: `Dòng ${invoiceItemId}`,
  openQty: 10,
  unitPrice: 50000,
  ...over,
});
const brief = (
  receipts: ProposalReceiptLine[],
  invoices: ProposalInvoiceLine[],
) =>
  proposeInvoiceLines(receipts, invoices).map(
    (p) => `${p.receiptLineId}-${p.invoiceItemId}:${p.qty}:${p.reason}`,
  );

describe('proposeInvoiceLines', () => {
  it('phiếu ba món, hóa đơn ba dòng chưa gắn mã: xếp theo tên đã học, trùng tên, rồi số lượng và giá', () => {
    expect(
      brief(
        [
          receipt('a'),
          receipt('b', { itemName: 'Má phanh trước' }),
          receipt('c', { openQty: 4, unitCost: 20000 }),
        ],
        [
          line('x', { knownCode: 'pt-a' }),
          line('y', { name: 'MÁ PHANH TRƯỚC', unitPrice: 90000 }),
          line('z', { openQty: 4, unitPrice: 20100 }),
        ],
      ),
    ).toEqual(['a-x:10:LEARNED', 'b-y:10:NAME', 'c-z:4:QTY_PRICE']);
  });

  it('dòng đã gắn mã khác không được xếp, dù trùng số lượng và giá', () => {
    expect(brief([receipt('a')], [line('x', { itemCode: 'PT-Z' })])).toEqual(
      [],
    );
    expect(brief([receipt('a')], [line('x', { knownCode: 'PT-Z' })])).toEqual(
      [],
    );
  });

  it('trùng số lượng và giá với hai dòng, hoặc hai món cùng hợp một dòng: để trống', () => {
    expect(brief([receipt('a')], [line('x'), line('y')])).toEqual([]);
    expect(brief([receipt('a'), receipt('b')], [line('x')])).toEqual([]);
  });

  it('hai món cùng mã lấy đúng dòng cùng số lượng', () => {
    const same = { itemCode: 'PT-1' };
    expect(
      brief(
        [receipt('a', { ...same, openQty: 5 }), receipt('b', same)],
        [line('x', same), line('y', { ...same, openQty: 5 })],
      ),
    ).toEqual(['a-y:5:CODE', 'b-x:10:CODE']);
  });

  it('một dòng hóa đơn chia cho hai món cùng mã tới khi hết số', () => {
    const same = { itemCode: 'PT-1' };
    expect(
      brief(
        [receipt('a', same), receipt('b', same)],
        [line('x', { ...same, openQty: 15 })],
      ),
    ).toEqual(['a-x:10:CODE', 'b-x:5:CODE']);
  });

  it('món đã đủ hóa đơn không xếp thêm; giá phiếu 0 không so được giá', () => {
    expect(
      brief([receipt('a', { openQty: 0 })], [line('x', { itemCode: 'PT-a' })]),
    ).toEqual([]);
    expect(brief([receipt('a', { unitCost: 0 })], [line('x')])).toEqual([]);
  });
});
