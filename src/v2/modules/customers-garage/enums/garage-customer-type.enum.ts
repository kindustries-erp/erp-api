/**
 * Loại khách garage (theo nhóm đối tác của KGara): chỉ cá nhân có CCCD và ngày sinh, mọi loại đều có thể có mã số thuế.
 */
export enum GarageCustomerType {
  /** Khách lẻ */
  INDIVIDUAL = 'INDIVIDUAL',
  /** Khách công ty */
  COMPANY = 'COMPANY',
  /** Bảo hiểm */
  INSURER = 'INSURER',
  /** Nhà cung cấp */
  SUPPLIER = 'SUPPLIER',
  /** Nội bộ */
  INTERNAL = 'INTERNAL',
  /** Gia công ngoài */
  OUTSOURCE = 'OUTSOURCE',
}

/** Loại tổ chức: dùng MST, không có CCCD và ngày sinh. */
export const ORGANIZATION_CUSTOMER_TYPES: ReadonlySet<GarageCustomerType> =
  new Set([
    GarageCustomerType.COMPANY,
    GarageCustomerType.INSURER,
    GarageCustomerType.SUPPLIER,
    GarageCustomerType.INTERNAL,
    GarageCustomerType.OUTSOURCE,
  ]);

/** CCCD đủ 12 số. Chuỗi rỗng để xóa. */
export const IDENTITY_NUMBER_PATTERN = /^$|^\d{12}$/;
/** MST: 10 số, hoặc 10 số kèm `-` và 3 số của chi nhánh. Chuỗi rỗng để xóa. */
export const TAX_CODE_PATTERN = /^$|^\d{10}(-\d{3})?$/;
