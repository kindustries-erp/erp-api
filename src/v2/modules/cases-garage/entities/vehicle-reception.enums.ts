/** Vòng đời phiếu tiếp nhận: nháp → đã nhận xe → đã giao xe; hủy từ DRAFT hoặc RECEIVED. */
export enum ReceptionStatus {
  DRAFT = 'DRAFT',
  RECEIVED = 'RECEIVED',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
}

/** Lần kiểm: lúc nhận xe hoặc lúc giao xe. */
export enum ReceptionStage {
  RECEPTION = 'RECEPTION',
  DELIVERY = 'DELIVERY',
}

/** Loại hư hỏng của ảnh chi tiết. */
export enum PhotoDamageType {
  SCRATCH = 'SCRATCH',
  DENT = 'DENT',
  CRACK = 'CRACK',
  PAINT = 'PAINT',
  BROKEN = 'BROKEN',
  OTHER = 'OTHER',
}

/** Mã góc dùng khi ảnh không thuộc góc cấu hình nào. */
export const OTHER_PHOTO_ANGLE = 'OTHER';

/** Mức nhiên liệu: 0 = E, 1 = 1/4, 2 = 1/2, 3 = 3/4, 4 = F. */
export const FUEL_LEVEL_MAX = 4;
