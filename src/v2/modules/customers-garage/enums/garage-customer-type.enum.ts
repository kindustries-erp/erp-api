/** Loại khách garage: cá nhân dùng CCCD, công ty dùng mã số thuế. */
export enum GarageCustomerType {
  INDIVIDUAL = 'INDIVIDUAL',
  COMPANY = 'COMPANY',
}

/** CCCD đủ 12 số. Chuỗi rỗng để xóa. */
export const IDENTITY_NUMBER_PATTERN = /^$|^\d{12}$/;
/** MST doanh nghiệp: 10 số, hoặc 10 số kèm `-` và 3 số của chi nhánh. Chuỗi rỗng để xóa. */
export const TAX_CODE_PATTERN = /^$|^\d{10}(-\d{3})?$/;
