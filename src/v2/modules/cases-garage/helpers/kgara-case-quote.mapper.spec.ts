import { kgaraRawToQuoteFields } from './kgara-case-quote.mapper';

describe('kgaraRawToQuoteFields', () => {
  it('không có raw_data thì mọi field null', () => {
    for (const raw of [null, undefined, {}]) {
      expect(kgaraRawToQuoteFields(raw)).toEqual({
        vatAmount: null,
        customerReceivableAmount: null,
        insurerReceivableAmount: null,
        quoteDetail: null,
      });
    }
  });

  it('VAT lấy TienThue của cả phiếu, không lấy riêng phần khách', () => {
    const r = kgaraRawToQuoteFields({
      TongTienThanhToan: 1080,
      TienThueKH: 30,
      TienThue: 80,
      TienThanhToanKH: 380,
      TienThanhToanBH: 700,
    });
    expect(r.vatAmount).toBe('80.00');
    expect(r.customerReceivableAmount).toBe('380.00');
    expect(r.insurerReceivableAmount).toBe('700.00');
  });

  it('đầu phiếu: cắt khoảng trắng, chuỗi rỗng thành null, số về number', () => {
    const { quoteDetail } = kgaraRawToQuoteFields({
      DiaChiKhachHang: '  12 Lê Lợi ',
      DienThoaiKhachHang: '',
      SoKM: '15000',
      TienKhauTruBaoHiem: 0,
      XeLamBaoHiem: false,
      NguoiMoiGioiName: 'A',
    });
    expect(quoteDetail).toMatchObject({
      customerAddress: '12 Lê Lợi',
      customerPhone: null,
      odometerKm: 15000,
      deductibleAmount: 0,
      discountAmount: null,
      isInsuranceVehicle: false,
      brokerName: 'A',
    });
  });

  it('3 loại hoa hồng đọc đúng khóa KGara; HH chung là TienFeedback', () => {
    const { quoteDetail } = kgaraRawToQuoteFields({
      TongTienThanhToan: 100,
      TienFeedback: 90,
      TienHoaHong: 999,
      TienHoaHongBaoHiem: 20,
      GiamDinhVienName: 'G',
      TienHoaHongMoiGioi: '30',
      NguoiMoiGioiName: 'M',
    });
    expect(quoteDetail).toMatchObject({
      generalCommissionAmount: 90,
      insurerCommissionAmount: 20,
      assessorName: 'G',
      brokerCommissionAmount: 30,
      brokerName: 'M',
    });
  });

  it('"Có VAT" theo tiền thuế của phiếu, không theo cờ đã tạo hóa đơn', () => {
    const flag = (raw: Record<string, unknown>) =>
      kgaraRawToQuoteFields({ TongTienThanhToan: 100, ...raw }).quoteDetail
        ?.hasVatInvoice;
    expect(flag({ TienThue: 8, TienThueKH: 0 })).toBe(true);
    expect(flag({ TienThue: 0, DaTaoHoaDonThue: true })).toBe(false);
  });
});

describe('số km', () => {
  it.each([
    ['103,942', 103942],
    [' 1,754 ', 1754],
    ['67000', 67000],
    [143, 143],
    ['0', 0],
    ['', null],
    ['10,5', null],
    ['1.754km', null],
  ])('%p → %p', (raw, expected) => {
    const detail = kgaraRawToQuoteFields({
      TongTienThanhToan: 100,
      SoKM: raw,
      SoKMTruoc: raw,
    }).quoteDetail;
    expect(detail?.odometerKm).toBe(expected);
    expect(detail?.previousOdometerKm).toBe(expected);
  });
});
