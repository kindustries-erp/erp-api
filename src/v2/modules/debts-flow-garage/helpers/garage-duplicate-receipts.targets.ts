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
];
