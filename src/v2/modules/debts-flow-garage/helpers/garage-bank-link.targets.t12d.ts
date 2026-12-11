import type { LinkTarget } from './garage-bank-link.plan';

/**
 * Plan A (KINDU-3911), anh duyệt 09/12/2026. Chạy: `--set=t12d`.
 * 2609-0051 (51K15649, Hoàng Thị Thảo Sương): sao kê 11/11 "Thao Suong chuyen khoan" 1.000.000 là thu một phần
 * HĐ 1768 (KH 2.914.920, phải thu sau HH chung 2.414.920). Tạo phiếu thu KH mới gắn sao kê, cấn trừ HĐ.
 */
export const BANK_LINK_TARGETS_T12D: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2609-0051',
    invoiceNo: '1768',
    invoiceTotal: 2914920,
    bankTxnId: '38fe6b8e-0d4a-4198-907f-12b16e89c2ee',
    bankAmount: 1000000,
    mode: 'NEW_RECEIPT',
    voucherCode: 'DT-GARA-261026-005968',
    payerType: 'KH',
  },
];
