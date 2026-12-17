/** Tổng tiền thanh toán (đã trừ chiết khấu) đọc từ vụ việc KGara; dùng khi dựng nợ gốc. */

/**
 * Safely extract net total payable amount from case data / raw payload
 * Prioritizes TongTienThanhToan / TienThanhToanKH / (TienCoThue - TienChietKhau)
 */
export function extractNetPayableAmount(item: any): number {
  if (!item) return 0;
  const raw = item.rawData || item;

  const tongTienThanhToan = Number(raw.TongTienThanhToan);
  if (!isNaN(tongTienThanhToan) && tongTienThanhToan > 0) {
    return tongTienThanhToan;
  }

  const tienThanhToanKH = Number(raw.TienThanhToanKH);
  if (!isNaN(tienThanhToanKH) && tienThanhToanKH > 0) {
    return tienThanhToanKH;
  }

  const tienCoThue = Number(raw.TienCoThue ?? item.tienCoThue ?? 0);
  const tienChietKhau = Number(raw.TienChietKhau ?? 0);
  if (tienChietKhau > 0 && tienCoThue > tienChietKhau) {
    return tienCoThue - tienChietKhau;
  }

  return isNaN(tienCoThue) ? 0 : tienCoThue;
}

/**
 * Tổng tiền thanh toán (đã trừ chiết khấu) của một vụ việc, dùng khi tính còn phải thu.
 * - Có TongTienThanhToan / TienChietKhau trong raw: tính lại từ raw (số ròng chuẩn).
 * - Raw thiếu field chiết khấu (dòng danh sách): giữ tienCoThue đã lưu, vì writer chi tiết đã lưu số ròng.
 * - Không có gì để dùng: fallback về extractNetPayableAmount.
 */
export function resolveStoredNetPayable(item: any): number {
  if (!item) return 0;
  const raw = item.rawData || item;
  const hasDiscountFields =
    Number(raw.TongTienThanhToan) > 0 || Number(raw.TienChietKhau) > 0;
  if (hasDiscountFields) {
    return extractNetPayableAmount(item);
  }
  const stored = Number(item.tienCoThue);
  if (!isNaN(stored) && stored > 0) {
    return stored;
  }
  return extractNetPayableAmount(item);
}
