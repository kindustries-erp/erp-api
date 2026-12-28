import { OPENING_DATE } from '../fixed-assets.constants';

export interface OpeningFigures {
  originalCost: number;
  months: number;
  openingMonths: number;
  openingAccumulated: number;
  inUseDate: string;
}

/** Lỗi của số đầu kỳ (tới hết 31/12/2026), trống khi hợp lệ. */
export function openingError(f: OpeningFigures): string | null {
  if (f.inUseDate > OPENING_DATE) {
    return 'Tài sản đưa vào dùng từ 01/01/2027 phải tạo từ đơn mua';
  }
  if (f.openingAccumulated > f.originalCost) {
    return 'Hao mòn lũy kế lớn hơn giá gốc';
  }
  if (f.openingMonths > f.months) {
    return 'Số tháng đã trích lớn hơn tổng số tháng';
  }
  if (f.openingMonths === f.months && f.openingAccumulated !== f.originalCost) {
    return 'Đã trích đủ số tháng thì hao mòn lũy kế phải bằng giá gốc';
  }
  if (f.openingMonths === 0 && f.openingAccumulated > 0) {
    return 'Có hao mòn lũy kế thì phải có số tháng đã trích';
  }
  return null;
}
