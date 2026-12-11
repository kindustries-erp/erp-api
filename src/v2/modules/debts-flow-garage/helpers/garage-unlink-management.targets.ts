import type { UnlinkTarget } from './garage-unlink-management.plan';

/**
 * Danh sách đã duyệt gỡ liên kết sao kê (KINDU-4109, anh duyệt 11/12/2026).
 * `PC-GARA-261020-978`: phiếu chi 2.950.000 (GR-PDV2609-0059) gắn nhầm vào dòng sao kê tiền về POS
 * 28.273.380 (12/10, `debit_amount` 0). Phiếu giữ PAID, chỉ gỡ liên kết để dòng POS không còn bị chiếm.
 */
export const UNLINK_MANAGEMENT_TARGETS: UnlinkTarget[] = [
  {
    voucherCode: 'PC-GARA-261020-978',
    caseCode: 'GR-PDV2609-0059',
    voucherType: 'PAYMENT',
    amount: 2950000,
    linkedTo: '5f11da5e-80b8-4188-8934-e7e2979f6f8c',
  },
];
