import type { LinkTarget } from './garage-bank-link.plan';

/**
 * Plan A (KINDU-3911), anh duyệt 09/12/2026. Chạy: `--set=t12c`.
 * - 2611-0035: phiếu thu KH 1.500.000 gắn sao kê HO THI THANH DUNG (đúng biển số 51H32322), cấn trừ HĐ 2238.
 * - 2609-0026: khoản BH 2.424.600 của DBV (sao kê 07/11, biển 30B71385) khớp HĐ 1920; tạo phiếu thu BH mới.
 *   Phiếu KH 2.964.600 cũ của 0026 bị hủy ở script fix-garage-no-statement-receipts (chạy trước).
 */
export const BANK_LINK_TARGETS_T12C: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2611-0035',
    invoiceNo: '2238',
    invoiceTotal: 2742000,
    bankTxnId: '8486416a-5c14-4720-a173-0841f097d075',
    bankAmount: 1500000,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261124-884',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2609-0026',
    invoiceNo: '1920',
    invoiceTotal: 2424600,
    bankTxnId: '81114d9f-69b5-436d-b63d-fc743d7ef328',
    bankAmount: 2424600,
    mode: 'NEW_RECEIPT',
    voucherCode: 'PT-GARA-261107-601',
    payerType: 'BH',
  },
];
