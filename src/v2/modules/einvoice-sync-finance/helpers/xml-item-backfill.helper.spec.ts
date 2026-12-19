import { planXmlItemBackfill } from './xml-item-backfill.helper';

const stored = {
  id: 'a',
  lineNo: 1,
  description: 'Dầu  máy',
  unitPrice: '500.00',
  preVatAmount: '1000.00',
  vatAmount: '0',
  totalAmount: '0',
  extraData: { note: 'giữ' },
};
const xml = {
  lineNo: 1,
  description: 'dầu máy',
  unitPrice: 500,
  preVatAmount: 1000,
  vatAmount: 81,
  totalAmount: 1081,
  extraData: { computedFields: ['totalAmount'], lineKind: 'GOODS' },
};

describe('planXmlItemBackfill', () => {
  it('bù số thiếu, ghi nguồn số liệu và giữ key khác', () => {
    expect(planXmlItemBackfill([stored], [xml])).toEqual({
      mismatched: false,
      updates: [
        {
          id: 'a',
          patch: {
            vatAmount: '81',
            totalAmount: '1081',
            extraData: {
              note: 'giữ',
              computedFields: ['totalAmount'],
              lineKind: 'GOODS',
            },
          },
        },
      ],
    });
  });

  it('không ghi đè số gốc, chỉ thay số đang tự tính', () => {
    const { updates } = planXmlItemBackfill(
      [
        {
          ...stored,
          vatAmount: '80',
          totalAmount: '1080',
          extraData: { computedFields: ['totalAmount'], lineKind: 'GOODS' },
        },
      ],
      [{ ...xml, extraData: { computedFields: [], lineKind: 'GOODS' } }],
    );
    expect(updates[0].patch).toEqual({
      totalAmount: '1081',
      extraData: { computedFields: [], lineKind: 'GOODS' },
    });
  });

  it('chạy lại lần hai không đổi gì', () => {
    const { updates } = planXmlItemBackfill(
      [
        {
          ...stored,
          vatAmount: '81',
          totalAmount: '1081',
          extraData: xml.extraData,
        },
      ],
      [xml],
    );
    expect(updates).toEqual([]);
  });

  it('ghép theo diễn giải và tiền, không theo vị trí', () => {
    const other = { ...xml, preVatAmount: 2000, vatAmount: 160, lineNo: 1 };
    const { updates } = planXmlItemBackfill(
      [stored, { ...stored, id: 'b', preVatAmount: '2000' }],
      [other, xml],
    );
    expect(updates.map((u) => [u.id, u.patch.vatAmount])).toEqual([
      ['a', '81'],
      ['b', '160'],
    ]);
  });

  it('khác số dòng hoặc khác tiền thì giữ nguyên tất cả', () => {
    const none = { updates: [], mismatched: true };
    expect(planXmlItemBackfill([stored], [xml, xml])).toEqual(none);
    expect(
      planXmlItemBackfill([stored], [{ ...xml, preVatAmount: 999 }]),
    ).toEqual(none);
  });
});
