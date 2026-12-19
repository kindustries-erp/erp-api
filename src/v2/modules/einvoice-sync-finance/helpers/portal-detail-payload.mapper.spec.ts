import { mapPortalDetail } from './portal-detail-payload.mapper';

const ctx = {
  direction: 'IN',
  sellerTaxCode: '0101',
  buyerTaxCode: '0202',
  taxInvoiceStatus: 1,
};

describe('portal-detail-payload.mapper', () => {
  it('header lấy field Cổng, diễn giải là dòng đầu', () => {
    const { header } = mapPortalDetail(
      {
        tgtcthue: 1000,
        tgtthue: 80,
        tgtttbso: 1080,
        nbten: 'CÔNG TY A',
        tthai: 1,
        hdhhdvu: [{ ten: 'Dầu máy', thtien: 1000, tsuat: '8%', tthue: 80 }],
      },
      ctx,
    );
    expect(header).toMatchObject({
      preVatAmount: 1000,
      vatAmount: 80,
      totalAmount: 1080,
      sellerName: 'CÔNG TY A',
      description: 'Dầu máy',
      taxInvoiceStatus: 1,
    });
    expect(header.discountAmount).toBeUndefined();
  });

  it('dòng hàng: Cổng để trống thì tính trên tiền đã trừ chiết khấu và đánh dấu tự tính', () => {
    const { items } = mapPortalDetail(
      {
        hdhhdvu: [
          {
            ten: 'Lọc gió',
            thtien: 1000,
            tsuat: 10,
            stckhau: 50,
            sluong: 2,
            dgia: 500,
          },
        ],
      },
      ctx,
    );
    expect(items[0]).toMatchObject({
      description: 'Lọc gió',
      quantity: 2,
      unitPrice: 500,
      preVatAmount: 1000,
      vatRate: 10,
      vatAmount: 95,
      discountAmount: 50,
      totalAmount: 1045,
      extraData: { computedFields: ['vatAmount', 'totalAmount'] },
    });
  });

  it('lấy tiền thuế từ ttkhac, giữ loại dòng và nhãn thuế suất chữ', () => {
    const { items } = mapPortalDetail(
      {
        hdhhdvu: [
          {
            ten: 'Lốp',
            thtien: 1000,
            tsuat: 0.08,
            tchat: 1,
            ttkhac: [{ ttruong: 'VATAmount', dlieu: '81' }],
          },
          { ten: 'Phí', thtien: 500, ltsuat: 'KCT', tchat: 3 },
        ],
      },
      ctx,
    );
    expect(items[0]).toMatchObject({ vatAmount: 81, totalAmount: 1081 });
    expect(items[0].extraData).toEqual({
      computedFields: ['totalAmount'],
      lineKind: 'GOODS',
    });
    expect(items[1].extraData).toMatchObject({
      lineKind: 'DISCOUNT',
      vatRateLabel: 'KCT',
    });
  });

  it('đánh số thứ tự dòng từ 1 theo thứ tự Cổng trả', () => {
    const { items } = mapPortalDetail(
      { hdhhdvu: [{ ten: 'B' }, { ten: 'A' }] },
      ctx,
    );
    expect(items.map((i) => [i.lineNo, i.description])).toEqual([
      [1, 'B'],
      [2, 'A'],
    ]);
  });

  it('không có dòng hàng thì danh sách rỗng, không diễn giải', () => {
    const payload = mapPortalDetail({}, ctx);
    expect(payload.items).toEqual([]);
    expect(payload.header.description).toBeUndefined();
  });
});
