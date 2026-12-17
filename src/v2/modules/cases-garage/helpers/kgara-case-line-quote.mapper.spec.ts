import {
  indexKgaraRawLines,
  kgaraRawLineToQuoteFields,
} from './kgara-case-line-quote.mapper';

const EMPTY = {
  printGroupName: null,
  isInsurance: null,
  insuranceApprovedAmount: null,
  totalCost: null,
  costAllocationType: null,
};

describe('kgara case line quote mapper', () => {
  const rawLines = indexKgaraRawLines({
    ListPhieuDichVuChiTiet: [
      {
        HdPhieuDichVuChiTietID: 'ABC-1',
        NhomInName: ' Nhân công ',
        CoBaoHiemChiTiet: false,
        TienBaoHiemDuyet: 0,
        TongVon: 250000,
        CostAllocationType: 'MANUAL_ERP',
      },
      { NhomInName: 'không có id' },
    ],
  });

  it('nối theo HdPhieuDichVuChiTietID, không phân biệt hoa thường', () => {
    expect(kgaraRawLineToQuoteFields(rawLines, 'abc-1')).toEqual({
      printGroupName: 'Nhân công',
      isInsurance: false,
      insuranceApprovedAmount: '0.00',
      totalCost: '250000.00',
      costAllocationType: 'MANUAL_ERP',
    });
    expect(rawLines.size).toBe(1);
  });

  it('đọc được khóa giá vốn dạng camelCase do ERP ghi', () => {
    const lines = indexKgaraRawLines({
      ListPhieuDichVuChiTiet: [
        {
          HdPhieuDichVuChiTietID: 'x',
          tongVon: 5,
          costAllocationType: 'WAREHOUSE_ISSUE',
        },
      ],
    });
    expect(kgaraRawLineToQuoteFields(lines, 'x')).toMatchObject({
      totalCost: '5.00',
      costAllocationType: 'WAREHOUSE_ISSUE',
    });
  });

  it('không khớp hoặc không có raw_data thì đủ khóa với null', () => {
    expect(kgaraRawLineToQuoteFields(rawLines, 'khac')).toEqual(EMPTY);
    expect(kgaraRawLineToQuoteFields(indexKgaraRawLines(null), 'x')).toEqual(
      EMPTY,
    );
    expect(kgaraRawLineToQuoteFields(rawLines, null)).toEqual(EMPTY);
  });
});
