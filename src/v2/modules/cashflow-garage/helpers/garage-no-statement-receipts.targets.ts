import type {
  CancelReceiptTarget,
  LoanUnlinkTarget,
} from './garage-no-statement-receipts.plan';

/**
 * Phiếu thu `PAID` của phiếu dịch vụ đã xuất HĐ nhưng không gắn sao kê, và không tìm được dòng sao kê khớp
 * (Plan A, KINDU-3911). Chỉ khớp số tiền thì không đủ: phiếu có dòng cùng số tiền nhưng khác biển số/HĐ vẫn nằm đây.
 * GR-PDV2607-0067 (1.510.200): anh duyệt hủy 09/12/2026 (khách chỉ phải trả 210.200 sau HH chung).
 * Loại ra theo quyết định của anh: GR-PDV2608-0006 cặp thu/chi tay 3.733.000: anh duyệt hủy 09/12/2026 (phiếu chi gắn voucherType PAYMENT).
 * Danh sách chỉ có hiệu lực sau khi anh duyệt; script chạy dry-run trước.
 */
export const CANCEL_RECEIPT_TARGETS: CancelReceiptTarget[] = [
  // 2608-0006: cặp thu/chi tay 3.733.000 là giả (anh xác nhận 09/12/2026); NCC 3.000.000 thực tế chưa trả.
  {
    caseCode: 'GR-PDV2608-0006',
    voucherCode: 'MIG-20260903-720FC4',
    amount: 3733000,
  },
  {
    caseCode: 'GR-PDV2608-0006',
    voucherCode: 'MIG-20260903-73E249',
    amount: 3733000,
    voucherType: 'PAYMENT',
  },
  {
    caseCode: 'GR-PDV2607-0067',
    voucherCode: 'MIG-20260828-B6EE34',
    amount: 1510200,
  },
  {
    caseCode: 'GR-PDV2606-0028',
    voucherCode: 'MIG-20260710-8D78BA',
    amount: 1500000,
  },
  {
    caseCode: 'GR-PDV2606-0028',
    voucherCode: 'DT-GARA-261019-523806',
    amount: 138400,
  },
  {
    caseCode: 'GR-PDV2607-0001',
    voucherCode: 'PT-GARA-261016-553',
    amount: 11880000,
  },
  {
    caseCode: 'GR-PDV2607-0005',
    voucherCode: 'MIG-20260905-2AE1C1',
    amount: 4191480,
  },
  {
    caseCode: 'GR-PDV2607-0014',
    voucherCode: 'DT-GARA-261019-571352',
    amount: 1080000,
  },
  {
    caseCode: 'GR-PDV2607-0022',
    voucherCode: 'MIG-20260828-0276FA',
    amount: 1000000,
  },
  {
    caseCode: 'GR-PDV2607-0022',
    voucherCode: 'DT-GARA-261019-717298',
    amount: 80000,
  },
  {
    caseCode: 'GR-PDV2607-0032',
    voucherCode: 'MIG-20260828-7B4806',
    amount: 1793610,
  },
  {
    caseCode: 'GR-PDV2607-0042',
    voucherCode: 'MIG-20260828-C1E0EA',
    amount: 1500000,
  },
  {
    caseCode: 'GR-PDV2607-0042',
    voucherCode: 'DT-GARA-261019-940199',
    amount: 120000,
  },
  {
    caseCode: 'GR-PDV2607-0059',
    voucherCode: 'MIG-20260731-7A72BF',
    amount: 540000,
  },
  {
    caseCode: 'GR-PDV2607-0061',
    voucherCode: 'MIG-20260822-3F3C29',
    amount: 3578310,
  },
  {
    caseCode: 'GR-PDV2607-0063',
    voucherCode: 'MIG-20260828-DED486',
    amount: 1882900,
  },
  {
    caseCode: 'GR-PDV2608-0017',
    voucherCode: 'DT-GARA-261019-735487',
    amount: 2000000,
  },
  {
    caseCode: 'GR-PDV2608-0036',
    voucherCode: 'MIG-20260828-97B7C6',
    amount: 500000,
  },
  {
    caseCode: 'GR-PDV2608-0043',
    voucherCode: 'PT-GARA-261012-084',
    amount: 2146000,
  },
  {
    caseCode: 'GR-PDV2608-0043',
    voucherCode: 'MIG-20260828-80E8D0',
    amount: 500000,
  },
  {
    caseCode: 'GR-PDV2608-0044',
    voucherCode: 'PT-GARA-261012-900',
    amount: 4589000,
  },
  {
    caseCode: 'GR-PDV2608-0044',
    voucherCode: 'MIG-20260828-86257A',
    amount: 1621000,
  },
  {
    caseCode: 'GR-PDV2608-0045',
    voucherCode: 'PT-GARA-261012-233',
    amount: 3712000,
  },
  {
    caseCode: 'GR-PDV2608-0045',
    voucherCode: 'MIG-20260821-A92FFF',
    amount: 500000,
  },
  {
    caseCode: 'GR-PDV2608-0047',
    voucherCode: 'MIG-20260903-A95342',
    amount: 3726000,
  },
  {
    caseCode: 'GR-PDV2609-0005',
    voucherCode: 'PT-GARA-261023-919',
    amount: 540000,
  },
  {
    caseCode: 'GR-PDV2609-0026',
    voucherCode: 'PT-GARA-261107-601',
    amount: 2964600,
  },
  {
    caseCode: 'GR-PDV2609-0051',
    voucherCode: 'DT-GARA-261026-005968',
    amount: 2914920,
  },
  {
    caseCode: 'GR-PDV2609-0057',
    voucherCode: 'DT-GARA-260923-807282',
    amount: 1080000,
  },
  {
    caseCode: 'GR-PDV2609-0062',
    voucherCode: 'DT-GARA-260928-062420',
    amount: 1000000,
  },
  {
    caseCode: 'GR-PDV2610-0003',
    voucherCode: 'PT-GARA-261020-025',
    amount: 1296000,
  },
  {
    caseCode: 'GR-PDV2610-0012',
    voucherCode: 'PT-GARA-261208-145',
    amount: 1928516,
  },
  {
    caseCode: 'GR-PDV2610-0017',
    voucherCode: 'PT-GARA-261118-844',
    amount: 6051780,
  },
  {
    caseCode: 'GR-PDV2610-0041',
    voucherCode: 'PT-GARA-261209-305',
    amount: 1296000,
  },
  {
    caseCode: 'GR-PDV2610-0056',
    voucherCode: 'DT-GARA-261029-714221',
    amount: 1944000,
  },
];

/** Dòng sao kê vay vốn đang bị gắn phiếu thu và cấn trừ HĐ: gỡ cấn trừ, hủy phiếu thu, bỏ settlement. */
export const LOAN_UNLINK_TARGETS: LoanUnlinkTarget[] = [
  {
    caseCode: 'GR-PDV2608-0027',
    voucherCode: 'MIG-20260811-DE52AB',
    amount: 1000000,
    bankRef: '868z2zE-8BH1SVyNq',
    invoiceNo: '1444',
  },
];
