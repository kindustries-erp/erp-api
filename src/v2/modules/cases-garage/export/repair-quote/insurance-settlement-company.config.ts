/**
 * TẠM THỜI: đầu trang Quyết toán lệnh cố định theo mẫu PDF của Greenway, khớp `garagePrintCompany.config.ts` của
 * erp-web. Hồ sơ công ty chưa có đủ hai chi nhánh; khi có thì bỏ cả hai file và đọc từ hồ sơ. Logo vẫn lấy từ hồ sơ.
 */
export const INSURANCE_SETTLEMENT_COMPANY = {
  companyName: 'CÔNG TY CỔ PHẦN GREENWAY AUTOMOTIVES',
  addressLines: [
    'CN1: 66 Phổ Quang, Phường Tân Sơn Hòa, TP. Hồ Chí Minh',
    'CN2: 554 Lê Văn Lương, Phường Tân Hưng, TP. Hồ Chí Minh',
  ],
  phone: '0853.64.65.66 & 0858.64.65.66',
} as const;
