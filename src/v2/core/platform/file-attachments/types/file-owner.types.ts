/** Loại chứng từ sở hữu file. Thêm owner mới (vd. Garage PR) chỉ cần thêm giá trị ở đây và đăng ký owner policy. */
export const FileOwnerType = {
  INVOICE: 'INVOICE',
  CALENDAR_EVENT: 'CALENDAR_EVENT',
  GARAGE_VEHICLE_RECEPTION: 'GARAGE_VEHICLE_RECEPTION',
  GARAGE_CASHFLOW_VOUCHER: 'GARAGE_CASHFLOW_VOUCHER',
  GARAGE_PROCUREMENT_REQUEST: 'GARAGE_PROCUREMENT_REQUEST',
  NETOFF_RECONCILIATION: 'NETOFF_RECONCILIATION',
  GARAGE_CASE_RECONCILIATION: 'GARAGE_CASE_RECONCILIATION',
  /** File sao kê gốc của một lần import (dòng tiền v2). */
  CASHFLOW_IMPORT_BATCH: 'CASHFLOW_IMPORT_BATCH',
  /** Chứng từ kèm một dòng sao kê hoặc phiếu sổ quỹ (dòng tiền v2). */
  CASHFLOW_MANAGEMENT_VOUCHER: 'CASHFLOW_MANAGEMENT_VOUCHER',
} as const;
export type FileOwnerType = (typeof FileOwnerType)[keyof typeof FileOwnerType];

/** Nhóm tài liệu. Map từ `document_type` của V1 (`HOA_DON`...). */
export const FileCategory = {
  HOA_DON: 'HOA_DON',
  BANG_KE: 'BANG_KE',
  HOP_DONG: 'HOP_DONG',
  /** Ảnh tình trạng xe (phiếu tiếp nhận garage). */
  ANH_XE: 'ANH_XE',
  KHAC: 'KHAC',
} as const;
export type FileCategory = (typeof FileCategory)[keyof typeof FileCategory];

/** `V2`: do module này upload. `LEGACY`: trỏ lại khóa R2 cũ của V1 (backfill hoặc registrar). Chỉ để truy vết. */
export const FileOrigin = {
  V2: 'V2',
  LEGACY: 'LEGACY',
} as const;
export type FileOrigin = (typeof FileOrigin)[keyof typeof FileOrigin];
