import type { LinkTarget } from './garage-bank-link.plan';

/**
 * Danh sách đã duyệt (Nhóm 1B, plan garage-debts-cleanup). Mỗi dòng khớp đúng 1 giao dịch sao kê
 * (số tiền = HĐ, đúng biển số hoặc số HĐ). Chỉ lấy dòng tiền thật từ khách/bảo hiểm, bỏ dòng "chuyển vốn nội bộ".
 */
export const BANK_LINK_TARGETS: LinkTarget[] = [
  {
    caseCode: 'GR-PDV2610-0023',
    invoiceNo: '1906',
    invoiceTotal: 2376000,
    bankTxnId: 'c798c3e8-8207-4a94-b67b-6444189c9b1b',
    bankAmount: 2376000,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261026-630',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2610-0031',
    invoiceNo: '1923',
    invoiceTotal: 5767200,
    bankTxnId: '315622c4-6f2b-42f5-8974-0ab47a7082ec',
    bankAmount: 5767200,
    mode: 'LINK_EXISTING',
    voucherCode: 'PT-GARA-261124-558',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2610-0054',
    invoiceNo: '2099',
    invoiceTotal: 5810400,
    bankTxnId: '6caf69c7-25df-4d63-97b6-7e3b8f3ec42b',
    bankAmount: 5810400,
    mode: 'CONVERT_EXPECTED',
    voucherCode: 'DT-GARA-261030-071121',
    payerType: 'KH',
  },
  {
    caseCode: 'GR-PDV2610-0010',
    invoiceNo: '1963',
    invoiceTotal: 5140800,
    bankTxnId: 'c121434e-5f8d-4557-9779-b6fc3b869233',
    bankAmount: 5140800,
    mode: 'SPLIT_EXPECTED',
    voucherCode: 'DT-GARA-261023-011896',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2610-0012',
    invoiceNo: '1929',
    invoiceTotal: 12356644,
    bankTxnId: '5d1f2149-10c4-4752-820f-86b8ba2876d7',
    bankAmount: 12356644,
    mode: 'SPLIT_EXPECTED',
    voucherCode: 'DT-GARA-261014-276102',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2610-0016',
    invoiceNo: '1927',
    invoiceTotal: 3901000,
    bankTxnId: 'd81e213f-a000-4a51-96bc-18f1e07844d9',
    bankAmount: 3901000,
    mode: 'SPLIT_EXPECTED',
    voucherCode: 'DT-GARA-261014-290128',
    payerType: 'BH',
  },
  {
    caseCode: 'GR-PDV2610-0044',
    invoiceNo: '1967',
    invoiceTotal: 1648700,
    bankTxnId: '37dfb288-6d9c-472e-b463-399c5788a4b3',
    bankAmount: 1648700,
    mode: 'SPLIT_EXPECTED',
    voucherCode: 'DT-GARA-261023-050430',
    payerType: 'BH',
  },
];
