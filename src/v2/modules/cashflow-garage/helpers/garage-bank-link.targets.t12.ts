import type { LinkTarget } from './garage-bank-link.plan';

/**
 * Plan A (KINDU-3911): phiếu thu `PAID` ghi tay/tự sinh trên phiếu đã xuất HĐ nay có dòng sao kê khớp
 * (số tiền + HĐ, biển số hoặc mã khách trong nội dung). Anh đã duyệt 7 dòng ngày 09/12/2026.
 * Chạy: `--set=t12`. Dòng sao kê 03/12 "Chuyen von noi bo" của 0041 bị loại, dùng dòng khách tự chuyển.
 */
export const BANK_LINK_TARGETS_T12: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2611-0041',
    invoiceNo: '2249',
    invoiceTotal: 63990000,
    bankTxnId: '0669855e-bd52-432c-8b03-48c8890d842c',
    bankAmount: 63990000,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261202-581',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2609-0048',
    invoiceNo: '2190',
    invoiceTotal: 57313440,
    bankTxnId: 'eb30c25e-e57e-4592-a7c1-e83b6548148e',
    bankAmount: 57313440,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261208-452',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2608-0099-Copy1-Copy1',
    invoiceNo: '1945',
    invoiceTotal: 38574170,
    bankTxnId: 'e036eb51-0eb1-481f-a2f8-e0399c2a1903',
    bankAmount: 38574170,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261106-495',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2611-0044',
    invoiceNo: '2250',
    invoiceTotal: 31531680,
    bankTxnId: 'ada769f5-7940-42b7-a05a-5e7f51dec191',
    bankAmount: 31531680,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261202-428',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2611-0024',
    invoiceNo: '2204',
    invoiceTotal: 28517400,
    bankTxnId: 'b240954c-f2af-42e7-908c-5408342b215b',
    bankAmount: 21712400,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261124-288',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2611-0047',
    invoiceNo: '2258',
    invoiceTotal: 4665600,
    bankTxnId: '2e16422a-bbfc-4df4-a53c-e20ec964503e',
    bankAmount: 4665600,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261204-530',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2611-0019',
    invoiceNo: '2135',
    invoiceTotal: 4791960,
    bankTxnId: '635f1338-2b66-469e-a653-95e5bf8c33d9',
    bankAmount: 4791960,
    mode: 'LINK_EXISTING',
    voucherCode: 'DT-GARA-261109-780511',
    payerType: 'KH',
  },
];
