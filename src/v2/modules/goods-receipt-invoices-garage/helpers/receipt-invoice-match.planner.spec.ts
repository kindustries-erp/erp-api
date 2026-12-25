import {
  type OpenInvoiceLine,
  type OpenReceiptLine,
  pairKey,
  planAutoMatches,
  planDocumentMatches,
  priceDiffRatio,
} from './receipt-invoice-match.planner';

const inv = (over: Partial<OpenInvoiceLine> = {}): OpenInvoiceLine => ({
  linkId: 'k1',
  invoiceId: 'i1',
  itemCode: 'PT-1',
  qty: 10,
  openQty: over.qty ?? 10,
  unitPrice: 50000,
  taxCode: '0100',
  orderIds: [],
  ...over,
});
const rec = (over: Partial<OpenReceiptLine> = {}): OpenReceiptLine => ({
  lineId: 'l1',
  receiptId: 'r1',
  itemCode: 'pt-1',
  qty: 10,
  openQty: over.qty ?? 10,
  unitCost: 50000,
  taxCode: '0100',
  orderId: null,
  orderInvoiceId: null,
  ...over,
});

describe('planAutoMatches', () => {
  it('một cặp rõ ràng thì khớp, không phân biệt hoa thường của mã hàng', () => {
    expect(planAutoMatches([inv()], [rec()])).toEqual([
      { linkId: 'k1', invoiceId: 'i1', lineId: 'l1', qty: 10 },
    ]);
  });

  it.each<[string, Partial<OpenInvoiceLine>, Partial<OpenReceiptLine>]>([
    ['khác số lượng', { qty: 9 }, {}],
    ['giá cao hơn 4%', { unitPrice: 52000 }, {}],
    ['khác mã số thuế', { taxCode: '0200' }, {}],
    ['thiếu mã số thuế', { taxCode: null }, { taxCode: null }],
    ['khác mã hàng', { itemCode: 'PT-2' }, {}],
    ['hóa đơn đã khớp dở', { openQty: 6 }, {}],
    ['phiếu đã khớp dở', {}, { openQty: 6 }],
    ['phiếu giá 0', {}, { unitCost: 0 }],
    ['đơn mua của phiếu gắn hóa đơn khác', {}, { orderInvoiceId: 'i9' }],
    ['hóa đơn gắn đơn mua khác', { orderIds: ['o1'] }, { orderId: 'o2' }],
  ])('không khớp khi %s', (_name, invoice, receipt) => {
    expect(planAutoMatches([inv(invoice)], [rec(receipt)])).toEqual([]);
  });

  it('giá lệch đúng 1% vẫn khớp, quá 1% thì không', () => {
    expect(planAutoMatches([inv({ unitPrice: 50500 })], [rec()])).toHaveLength(
      1,
    );
    expect(planAutoMatches([inv({ unitPrice: 49500 })], [rec()])).toHaveLength(
      1,
    );
    expect(planAutoMatches([inv({ unitPrice: 50501 })], [rec()])).toHaveLength(
      0,
    );
  });

  it('hai phiếu cùng hợp, hoặc hai hóa đơn cùng hợp: không tự chọn', () => {
    expect(planAutoMatches([inv()], [rec(), rec({ lineId: 'l2' })])).toEqual(
      [],
    );
    expect(planAutoMatches([inv(), inv({ linkId: 'k2' })], [rec()])).toEqual(
      [],
    );
  });

  it('đơn mua đã gắn hóa đơn thì chỉ xét phiếu của đơn đó', () => {
    const pairs = planAutoMatches(
      [inv({ orderIds: ['o1'], taxCode: null })],
      [
        rec({ orderId: 'o1', orderInvoiceId: 'i1' }),
        rec({ lineId: 'l2', orderId: 'o2' }),
      ],
    );
    expect(pairs.map((p) => p.lineId)).toEqual(['l1']);
  });

  it('cặp kế toán đã gỡ không tự khớp lại', () => {
    expect(
      planAutoMatches([inv()], [rec()], new Set([pairKey('k1', 'l1')])),
    ).toEqual([]);
  });
});

describe('priceDiffRatio', () => {
  it('trả tỷ lệ lệch so với phiếu nhập', () => {
    expect(priceDiffRatio(52000, 50000)).toBeCloseTo(0.04);
    expect(priceDiffRatio(52000, 0)).toBeNull();
  });
});

describe('planDocumentMatches', () => {
  const A = { itemCode: 'A' };
  const B = { itemCode: 'B', unitPrice: 200 };
  const invoiceAB = (id: string) => [
    inv({ ...A, linkId: `${id}-a`, invoiceId: id }),
    inv({ ...B, linkId: `${id}-b`, invoiceId: id }),
  ];
  const receiptAB = (id: string) => [
    rec({ ...A, lineId: `${id}-a`, receiptId: id }),
    rec({ itemCode: 'B', unitCost: 200, lineId: `${id}-b`, receiptId: id }),
  ];
  const brief = (...args: Parameters<typeof planDocumentMatches>) =>
    planDocumentMatches(...args).map((pairs) =>
      pairs.map((p) => `${p.lineId}=${p.linkId}`),
    );

  it('món A hợp hai hóa đơn nhưng chỉ một hóa đơn hợp cả phiếu: khớp cả phiếu', () => {
    const invoices = [
      ...invoiceAB('i1'),
      inv({ ...A, linkId: 'i2-a', invoiceId: 'i2' }),
    ];
    expect(planAutoMatches(invoices, receiptAB('r1'))).toHaveLength(1);
    expect(brief(invoices, receiptAB('r1'))).toEqual([
      ['r1-a=i1-a', 'r1-b=i1-b'],
    ]);
  });

  it('hai hóa đơn cùng hợp cả phiếu, hoặc hai phiếu cùng hợp một hóa đơn: để kế toán chọn', () => {
    expect(
      brief([...invoiceAB('i1'), ...invoiceAB('i2')], receiptAB('r1')),
    ).toEqual([]);
    expect(
      brief(invoiceAB('i1'), [...receiptAB('r1'), ...receiptAB('r2')]),
    ).toEqual([]);
  });

  it('phiếu một món khác cũng hợp hóa đơn đó: để kế toán chọn', () => {
    const other = rec({ ...A, lineId: 'r2-a', receiptId: 'r2' });
    expect(brief(invoiceAB('i1'), [...receiptAB('r1'), other])).toEqual([]);
  });

  it('phiếu một món không đủ bằng chứng để xét cả phiếu', () => {
    expect(brief(invoiceAB('i1'), [receiptAB('r1')[0]])).toEqual([]);
  });

  it('một món lệch số lượng, đã bị gỡ, hoặc có mã chưa nạp đủ: không khớp phiếu', () => {
    const short = receiptAB('r1');
    short[1] = { ...short[1], qty: 8, openQty: 8 };
    expect(brief(invoiceAB('i1'), short)).toEqual([]);
    expect(
      brief(
        invoiceAB('i1'),
        receiptAB('r1'),
        new Set([pairKey('i1-a', 'r1-a')]),
      ),
    ).toEqual([]);
    expect(
      brief(invoiceAB('i1'), receiptAB('r1'), new Set(), new Set(['A'])),
    ).toEqual([]);
  });

  it('hai món cùng mã cùng số lượng dùng hai dòng hóa đơn khác nhau', () => {
    const invoices = [inv({ ...A, linkId: 'k1' }), inv({ ...A, linkId: 'k2' })];
    const receipts = [rec({ ...A, lineId: 'l1' }), rec({ ...A, lineId: 'l2' })];
    expect(brief(invoices, receipts)).toEqual([['l1=k1', 'l2=k2']]);
    expect(brief([invoices[0]], receipts)).toEqual([]);
  });
});
