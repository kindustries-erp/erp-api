import {
  buildCatalogRawData,
  catalogUnitPrice,
  parseGarageCatalogRows,
  parseMergedCodes,
  resolveCatalogItemType,
} from './garage-item-catalog-import.helper';

describe('garage-item-catalog-import.helper', () => {
  describe('resolveCatalogItemType', () => {
    it('ưu tiên tiền tố chuẩn của mã', () => {
      expect(resolveCatalogItemType('DV-000001', 'PT', 'VT-PT')).toBe('DV');
      expect(resolveCatalogItemType('PT-000002', 'DV', null)).toBe('PT');
    });

    it('mã không có tiền tố chuẩn thì theo loại và nhóm trong file', () => {
      expect(resolveCatalogItemType('HH-000001', 'DV', 'DV-SCC')).toBe('DV');
      expect(resolveCatalogItemType('HH-000002', 'PT', 'VTTH-SCC')).toBe('VT');
      expect(resolveCatalogItemType('GR-HH-000003', 'PT', 'VT-PT')).toBe('PT');
      expect(resolveCatalogItemType('A2055018201', '', null)).toBe('PT');
    });
  });

  describe('parseMergedCodes', () => {
    it('đọc danh sách mã gộp và chuẩn hóa', () => {
      expect(
        parseMergedCodes('{"mergedMaSo": ["dv-000145", " DV-000146 "]}'),
      ).toEqual(['DV-000145', 'DV-000146']);
    });

    it('rỗng hoặc sai định dạng thì trả mảng rỗng', () => {
      expect(parseMergedCodes(null)).toEqual([]);
      expect(parseMergedCodes('')).toEqual([]);
      expect(parseMergedCodes('không phải json')).toEqual([]);
      expect(parseMergedCodes('{"other": 1}')).toEqual([]);
    });
  });

  describe('buildCatalogRawData', () => {
    it('chỉ giữ trường có giá trị', () => {
      expect(
        buildCatalogRawData({
          code: 'DV-000014',
          name: 'Công tháo lắp',
          salePrice: 750000,
          purchasePrice: '',
          vehicleBrand: '  ',
          note: 'Ghi chú',
          extendData: '{"mergedMaSo":["DV-000145"]}',
        }),
      ).toEqual({
        mergedCodes: ['DV-000145'],
        salePrice: 750000,
        note: 'Ghi chú',
      });
    });

    it('không có gì thì trả null', () => {
      expect(buildCatalogRawData({ code: 'X', name: 'Y' })).toBeNull();
    });

    it('giữ giá bằng 0 và bỏ giá không phải số', () => {
      expect(
        buildCatalogRawData({
          code: 'X',
          name: 'Y',
          purchasePrice: 0,
          salePrice: 'abc',
        }),
      ).toEqual({ purchasePrice: 0 });
    });
  });

  describe('catalogUnitPrice', () => {
    it('nhận số hoặc chuỗi số, làm tròn 2 số lẻ', () => {
      expect(catalogUnitPrice(60000)).toBe(60000);
      expect(catalogUnitPrice(' 1250.555 ')).toBe(1250.56);
      expect(catalogUnitPrice(0)).toBe(0);
    });

    it('trống, không phải số hoặc âm thì null', () => {
      expect(catalogUnitPrice(undefined)).toBeNull();
      expect(catalogUnitPrice('')).toBeNull();
      expect(catalogUnitPrice('abc')).toBeNull();
      expect(catalogUnitPrice(-5)).toBeNull();
    });
  });

  describe('parseGarageCatalogRows', () => {
    it('tạo bản ghi đầy đủ cho dòng hợp lệ', () => {
      const { records, errors } = parseGarageCatalogRows([
        {
          code: 'HH-000156',
          name: '  Mỡ tra   ắc thắng ',
          unit: 'Tuýp',
          typeCode: 'PT',
          groupCode: 'vtth-scc',
          purchasePrice: 25000,
          salePrice: 60000,
        },
      ]);
      expect(errors).toEqual([]);
      expect(records).toEqual([
        {
          itemCode: 'HH-000156',
          itemName: 'Mỡ tra ắc thắng',
          nameNormalized: 'mo tra ac thang',
          unit: 'Tuýp',
          itemType: 'VT',
          itemGroup: 'VTTH-SCC',
          unitPrice: 60000,
          purchasePrice: 25000,
          rawData: { purchasePrice: 25000, salePrice: 60000 },
        },
      ]);
    });

    it('nhóm trống thì itemGroup null, ĐVT trống thì unit null', () => {
      const { records } = parseGarageCatalogRows([
        { code: 'DV-000135', name: 'Gia công', typeCode: 'DV' },
      ]);
      expect(records[0]).toMatchObject({
        itemGroup: null,
        unit: null,
        itemType: 'DV',
        unitPrice: null,
        purchasePrice: null,
        rawData: null,
      });
    });

    it('báo lỗi theo số dòng Excel: thiếu mã, thiếu tên, trùng mã, quá dài', () => {
      const { records, errors } = parseGarageCatalogRows([
        { code: '', name: 'A' },
        { code: 'PT-1', name: '' },
        { code: 'PT-2', name: 'B' },
        { code: 'pt-2', name: 'B lặp' },
        { code: 'PT-3', name: 'x'.repeat(256) },
        { code: 'PT-4', name: 'C', unit: 'u'.repeat(51) },
        { code: 'PT-5', name: 'D', groupCode: 'G'.repeat(33) },
      ]);
      expect(records.map((r) => r.itemCode)).toEqual(['PT-2']);
      expect(errors).toEqual([
        'Dòng 2: thiếu MaSo',
        'Dòng 3 (PT-1): thiếu TenSanPham',
        'Dòng 5 (PT-2): trùng mã với dòng 4',
        'Dòng 6 (PT-3): TenSanPham dài hơn 255 ký tự',
        'Dòng 7 (PT-4): ĐVT dài hơn 50 ký tự',
        'Dòng 8 (PT-5): MaSoNhomSanPham dài hơn 32 ký tự',
      ]);
    });
  });
});
