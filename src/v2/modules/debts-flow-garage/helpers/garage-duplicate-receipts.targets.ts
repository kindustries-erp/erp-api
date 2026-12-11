import type { DuplicateTarget } from './garage-duplicate-receipts.plan';

/**
 * Danh sách đã duyệt (Nhóm 1A, plan garage-debts-cleanup). Các phiếu `MIG-20260905-*` không gắn sao kê,
 * trùng đúng số tiền với phiếu cũ đã gắn sao kê và đã cấn trừ HĐ. `GR-PDV2606-0007` hủy cả cặp thu và chi.
 * `MIG-20260912-E1D573` gắn nhầm vào `GR-PDV2605-0013`: sao kê của nó là "HD 929" của `GR-PDV2605-0006`.
 */
export const DUPLICATE_RECEIPT_TARGETS: DuplicateTarget[] = [
  {
    voucherCode: 'MIG-20260905-E6CA83',
    caseCode: 'GR-PDV2606-0007',
    voucherType: 'RECEIPT',
    amount: 12722400,
    keepVoucherCode: 'MIG-20260603-3F7A0F',
  },
  {
    voucherCode: 'MIG-20260905-4D5FDC',
    caseCode: 'GR-PDV2606-0007',
    voucherType: 'PAYMENT',
    amount: 12722400,
    keepVoucherCode: 'MIG-20260603-3F7A0F',
  },
  {
    voucherCode: 'MIG-20260905-1987DF',
    caseCode: 'GR-PDV2606-0009',
    voucherType: 'RECEIPT',
    amount: 4417200,
    keepVoucherCode: 'MIG-20260612-751AF7',
  },
  {
    voucherCode: 'MIG-20260905-F7C0A1',
    caseCode: 'GR-PDV2606-0018',
    voucherType: 'RECEIPT',
    amount: 16092000,
    keepVoucherCode: 'MIG-20260612-E9DE17',
  },
  {
    // Phiếu giữ 6.318.000 = 5.850.000 + VAT 468.000, đã cấn trừ HĐ 1063.
    voucherCode: 'MIG-20260905-C1007C',
    caseCode: 'GR-PDV2606-0020',
    voucherType: 'RECEIPT',
    amount: 5850000,
    keepVoucherCode: 'MIG-20260717-D475FA',
  },
  {
    voucherCode: 'MIG-20260905-821BB8',
    caseCode: 'GR-PDV2606-0021',
    voucherType: 'RECEIPT',
    amount: 6725700,
    keepVoucherCode: 'MIG-20260615-7AD457',
  },
  {
    voucherCode: 'MIG-20260905-6A0761',
    caseCode: 'GR-PDV2606-0038',
    voucherType: 'RECEIPT',
    amount: 48678110,
    keepVoucherCode: 'MIG-20260626-55266B',
  },
  {
    voucherCode: 'MIG-20260912-E1D573',
    caseCode: 'GR-PDV2605-0013',
    voucherType: 'RECEIPT',
    amount: 5063580,
    keepVoucherCode: 'MIG-20260912-F10D94',
    keepInOtherCase: true,
  },
  // KINDU-4109: dòng sao kê bị gắn vượt tiền (production 2026-12-11, tổng dư 11.296.800).
  {
    // Sao kê 12/02 15.405.800 chỉ đủ HĐ 295 + 296; KGara ghi 0087 đã thu 0, 0019 đã thu 2.943.000.
    voucherCode: 'MIG-20260212-22607E',
    caseCode: 'GR-PDV2601-0087',
    voucherType: 'RECEIPT',
    amount: 2943000,
    keepVoucherCode: 'MIG-20260212-CB7936',
    keepInOtherCase: true,
  },
  {
    // Phiếu gốc đã hủy, tách thành Copy1/Copy2; khoản thu nằm ở bản copy (HĐ 1216).
    voucherCode: 'MIG-20260707-392671',
    caseCode: 'GR-PDV2607-0018',
    voucherType: 'RECEIPT',
    amount: 2505600,
    keepVoucherCode: 'MIG-20260707-B604A9',
    keepInOtherCase: true,
  },
  {
    // Như trên, bản copy giữ phiếu thu (HĐ 1217).
    voucherCode: 'MIG-20260721-102EE0',
    caseCode: 'GR-PDV2607-0018',
    voucherType: 'RECEIPT',
    amount: 5848200,
    keepVoucherCode: 'MIG-20260721-7EB230',
    keepInOtherCase: true,
  },
  {
    // KINDU-4109: phiếu chi 07/12 còn PAID trên phiếu dịch vụ đã hủy, không có bản Copy và không có phiếu thu.
    voucherCode: 'PC-GARA-261207-130',
    caseCode: 'GR-PDV2608-0057',
    voucherType: 'PAYMENT',
    amount: 173020,
    onCancelledCase: true,
  },
];
