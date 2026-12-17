import type { LinkTarget } from './garage-bank-link.plan';

/**
 * Đợt 3 (rà soát GR-PDV2608-0024/0026): HĐ 1449 đã cấn trừ đủ vào sao kê Bảo Long nhưng dự thu BH vẫn `EXPECTED`.
 * Chuyển dự thu thành phiếu thu BH `PAID` gắn đúng dòng sao kê. Dự thu `EXPECTED` không có phân bổ LEGACY nên an toàn.
 */
export const BANK_LINK_TARGETS_T8_FIX: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2608-0024',
    invoiceNo: '1449',
    invoiceTotal: 2513200,
    bankTxnId: 'a44ea921-e64b-496a-a9af-4314499a753e',
    bankAmount: 2513200,
    bankRowAmount: 7500720,
    mode: 'CONVERT_EXPECTED',
    voucherCode: 'DT-GARA-261019-544354',
    payerType: 'BH',
  },
];
