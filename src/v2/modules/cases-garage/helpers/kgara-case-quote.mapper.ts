import type { CaseQuoteDetail } from '../entities/case-quote-detail.type';
import { resolveReceivable } from '../rules/case-money.rules';

type Raw = Record<string, unknown>;

export interface KgaraCaseQuoteFields {
  vatAmount: string | null;
  customerReceivableAmount: string | null;
  insurerReceivableAmount: string | null;
  quoteDetail: CaseQuoteDetail | null;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** KGara trả số km dạng chuỗi có dấu phẩy hàng nghìn (`103,942`). */
const odometer = (v: unknown): number | null =>
  num(
    typeof v === 'string' && /^\d{1,3}(,\d{3})+$/.test(v.trim())
      ? v.replace(/,/g, '')
      : v,
  );

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

const money = (v: number | null): string | null =>
  v === null ? null : v.toFixed(2);

function toQuoteDetail(raw: Raw): CaseQuoteDetail {
  return {
    customerAddress: text(raw.DiaChiKhachHang),
    customerPhone: text(raw.DienThoaiKhachHang),
    taxCode: text(raw.MaSoThue),
    driverName: text(raw.TenLaiXe),
    engineNumber: text(raw.SoMay),
    odometerKm: odometer(raw.SoKM),
    previousOdometerKm: odometer(raw.SoKMTruoc),
    isInsuranceVehicle: raw.XeLamBaoHiem === true,
    // "Có VAT": theo tiền thuế của phiếu, không theo cờ đã tạo hóa đơn.
    hasVatInvoice: (resolveReceivable(raw).vatAmount ?? 0) > 0,
    goodsTotalAmount: num(raw.TongTienHang),
    preTaxAmount: num(raw.TienChuaThue),
    totalPayableAmount: num(raw.TongTienThanhToan),
    discountRate: num(raw.TyLeChietKhau),
    discountAmount: num(raw.TienChietKhau),
    deductibleAmount: num(raw.TienKhauTruBaoHiem),
    penaltyAmount: num(raw.TienChiPhiCheTai),
    afterPenaltyAmount: num(raw.TienSauCheTai),
    generalCommissionAmount: num(raw.TienFeedback),
    insurerCommissionAmount: num(raw.TienHoaHongBaoHiem),
    assessorName: text(raw.GiamDinhVienName),
    brokerCommissionAmount: num(raw.TienHoaHongMoiGioi),
    brokerName: text(raw.NguoiMoiGioiName),
    externalPartsCost: num(raw.ChiPhiPhuTungNgoaiPhieu),
    outsourceLaborCost: num(raw.ChiPhiGiaCongThueNgoai),
  };
}

/**
 * Tiền và đầu phiếu báo giá của vụ việc từ payload KGara; số tiền theo `rules/`.
 * Không có payload thì mọi field là null (không suy ra số 0).
 */
export function kgaraRawToQuoteFields(rawData: unknown): KgaraCaseQuoteFields {
  if (!rawData || typeof rawData !== 'object' || !Object.keys(rawData).length) {
    return {
      vatAmount: null,
      customerReceivableAmount: null,
      insurerReceivableAmount: null,
      quoteDetail: null,
    };
  }
  const raw = rawData as Raw;
  const receivable = resolveReceivable(raw);
  return {
    vatAmount: money(receivable.vatAmount),
    customerReceivableAmount: money(receivable.customerReceivable),
    insurerReceivableAmount: money(receivable.insurerReceivable),
    quoteDetail: toQuoteDetail(raw),
  };
}
