import type { LinkTarget } from './garage-bank-link.plan';

/**
 * KINDU-4109, anh duyệt 11/12/2026. Chạy: `--set=t12e`.
 * GR-PDV2611-0008-Copy3 (CÔNG TY TNHH ACTR): dự thu tự sinh DT-GARA-261112-136282 (18.460.000, EXPECTED)
 * khớp tuyệt đối sao kê 07/12 "08621wUM-8EAdpayuD" (B/O CONG TY TNHH ACTR, 18.460.000) và HĐ 2168 (18.460.000).
 * Chuyển phiếu thành đã thu KH, gắn sao kê, cấn trừ HĐ để xóa phải thu của phiếu dịch vụ.
 */
export const BANK_LINK_TARGETS_T12E: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2611-0008-Copy3',
    invoiceNo: '2168',
    invoiceTotal: 18460000,
    bankTxnId: '415ade33-6143-4954-a961-50a03bdce971',
    bankAmount: 18460000,
    mode: 'CONVERT_EXPECTED',
    voucherCode: 'DT-GARA-261112-136282',
    payerType: 'KH',
  },
];
