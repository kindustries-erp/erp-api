/**
 * Snapshot các trường list-level tại thời điểm sync chi tiết phiếu.
 * List sync cập nhật trạng thái, ngày hoàn thành và `raw_data.TienCoThue`, nhưng giữ cột `tien_co_thue`
 * khi dòng danh sách thiếu field chiết khấu (`resolveStoredRevenue`). Vì vậy số tiền phải so ở `raw_data`,
 * không so ở cột; so snapshot với giá trị hiện tại để biết phiếu đã đổi và cần sync chi tiết lại.
 */
export interface KgaraDetailSnapshot {
  tinhTrang: number | null;
  tienCoThue: number;
  ngayHoanThanh: string | null;
  /** `raw_data.TienCoThue` lúc tải chi tiết. Snapshot cũ (trước 2026-12) không có key này. */
  headerTienCoThue?: number;
}

interface SnapshotSource {
  tinhTrangDichVu?: number | null;
  tienCoThue?: number | string | null;
  ngayHoanThanhCongViec?: Date | string | null;
  rawData?: any;
}

/** Sai số tiền cho phép, cùng `MONEY_TOLERANCE` của cảnh báo `HEADER_STALE` ở V2. */
const MONEY_TOLERANCE = 1;

const toAmount = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function buildDetailSnapshot(c: SnapshotSource): KgaraDetailSnapshot {
  const done = c.ngayHoanThanhCongViec
    ? new Date(c.ngayHoanThanhCongViec)
    : null;
  return {
    tinhTrang: c.tinhTrangDichVu ?? null,
    tienCoThue: Number(c.tienCoThue ?? 0) || 0,
    ngayHoanThanh:
      done && !Number.isNaN(done.getTime()) ? done.toISOString() : null,
    headerTienCoThue: toAmount(c.rawData?.TienCoThue) ?? 0,
  };
}

/**
 * Đầu phiếu lệch chi tiết: đã có chi tiết (`TongTienThanhToan`) nhưng tổng thanh toán khác
 * `TienCoThue − TienChietKhau`. Cùng công thức cảnh báo `HEADER_STALE` của cases-garage V2.
 */
export function headerOutOfSync(raw: any): boolean {
  const total = toAmount(raw?.TongTienThanhToan);
  if (total === null) return false;
  const gross = toAmount(raw?.TienCoThue);
  if (gross === null) return false;
  const discount = toAmount(raw?.TienChietKhau) ?? 0;
  return Math.abs(total - (gross - discount)) > MONEY_TOLERANCE;
}

/**
 * Phiếu cần sync chi tiết lại khi:
 * - trạng thái, số tiền cột hoặc ngày hoàn thành khác snapshot;
 * - snapshot có `headerTienCoThue` và `raw_data.TienCoThue` đã khác số đó;
 * - chưa có snapshot hoặc snapshot cũ (thiếu `headerTienCoThue`) mà đầu phiếu lệch chi tiết.
 * Sau lần tải lại, snapshot có `headerTienCoThue` nên phiếu lệch sẵn ở KGara không bị tải lại mãi.
 */
export function isDetailStale(c: SnapshotSource): boolean {
  const snap = c.rawData?.__detailSnapshot as KgaraDetailSnapshot | undefined;
  if (!snap) return headerOutOfSync(c.rawData);
  const now = buildDetailSnapshot(c);
  if (
    snap.tinhTrang !== now.tinhTrang ||
    snap.tienCoThue !== now.tienCoThue ||
    snap.ngayHoanThanh !== now.ngayHoanThanh
  ) {
    return true;
  }
  if (snap.headerTienCoThue === undefined) return headerOutOfSync(c.rawData);
  return (
    Math.abs(snap.headerTienCoThue - now.headerTienCoThue!) > MONEY_TOLERANCE
  );
}

/** Mảng hạng mục chi tiết trong `raw_data` (tên key khác nhau theo loại chứng từ KGara). */
const detailLines = (raw: any): unknown =>
  raw?.ListPhieuDichVuChiTiet || raw?.PhieuDichVuChiTiet || raw?.HoaDonChiTiet;

/**
 * Phiếu cần sync chi tiết ở lượt theo lô (không `force`) khi:
 * - chưa có mảng chi tiết;
 * - mảng rỗng và chưa có snapshot (chưa từng tải chi tiết);
 * - hoặc `isDetailStale`.
 * Mảng rỗng mà đã có snapshot là KGara trả phiếu không có hạng mục (báo giá trống, phiếu hủy):
 * chỉ tải lại khi `isDetailStale`, tránh gọi `/detail/` ở mọi lượt.
 */
export function needsDetailSync(c: SnapshotSource): boolean {
  const lines = detailLines(c.rawData);
  if (!Array.isArray(lines)) return true;
  if (lines.length === 0 && !c.rawData?.__detailSnapshot) return true;
  return isDetailStale(c);
}
