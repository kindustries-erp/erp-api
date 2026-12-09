import type { LinkTarget } from './garage-bank-link.plan';

/**
 * Plan A (KINDU-3911): một lần SAILUN VIỆT NAM chuyển 79.348.006 (26/11/2026, sao kê 0861cN3w-8DuEj9oeT)
 * trả HĐ 1822 + 1943 + 1944 (xe 70A-45967). Anh đã duyệt gắn cho 3 phiếu thu ngày 09/12/2026.
 * Chạy: `--set=t12b`.
 */
const BANK_TXN_ID = '3f5141d2-3898-4754-a004-7d0c0d2c3de4';
const BANK_ROW = 79348006;

export const BANK_LINK_TARGETS_T12B: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2608-0099-Copy1',
    invoiceNo: '1944',
    invoiceTotal: 59322240,
    bankTxnId: BANK_TXN_ID,
    bankAmount: 59322240,
    bankRowAmount: BANK_ROW,
    mode: 'LINK_EXISTING',
    voucherCode: 'DT-GARA-261016-332532',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2608-0099-Copy1-Copy1',
    invoiceNo: '1943',
    invoiceTotal: 16925086,
    bankTxnId: BANK_TXN_ID,
    bankAmount: 16925086,
    bankRowAmount: BANK_ROW,
    mode: 'LINK_EXISTING',
    voucherCode: 'DT-GARA-261016-318507',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2609-0070',
    invoiceNo: '1822',
    invoiceTotal: 3100680,
    bankTxnId: BANK_TXN_ID,
    bankAmount: 3100680,
    bankRowAmount: BANK_ROW,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261127-556',
    payerType: 'KH',
  },
];
