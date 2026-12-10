import type { NetoffFixTarget } from './garage-invoice-netoff-fix.plan';

/**
 * Plan B, đợt 1 (anh duyệt 2026-12-10). Ký hiệu HĐ C26TGA.
 *  1. HĐ 980 bị thay thế bởi 1252: chuyển cấn trừ dòng "HD 980" sang 1252.
 *  2. Dòng 21/03 "Thanh Hung tt hoa don 488 va 489" (2.700.000): cấn trừ 488 + 489;
 *     gỡ 489 khỏi dòng 05/06 HONG VIEN THANH (không nhắc HĐ 489).
 *  3. Dòng 09/06 ĐẶNG BÁ THÀNH 8.418.800 (xe 51K51869): cấn trừ 947 + 943 + 946.
 */
export const INVOICE_NETOFF_FIX_TARGETS: readonly NetoffFixTarget[] = [
  {
    invoiceNo: '980',
    serialNo: 'C26TGA',
    bankRef: 'FT26152637989980',
    amount: 4_400_000,
    action: 'REMOVE',
    reason: 'HĐ 980 bị thay thế bởi 1252',
  },
  {
    invoiceNo: '1252',
    serialNo: 'C26TGA',
    bankRef: 'FT26152637989980',
    amount: 4_400_000,
    action: 'ADD',
    reason: 'HĐ thay thế 980',
  },
  {
    invoiceNo: '489',
    serialNo: 'C26TGA',
    bankRef: 'FT26156398635517',
    amount: 1_080_000,
    action: 'REMOVE',
    reason: 'dòng 05/06 không nhắc HĐ 489; 489 đã có dòng 21/03',
  },
  {
    invoiceNo: '488',
    serialNo: 'C26TGA',
    bankRef: '8683CXbM-87lIr7ODq',
    amount: 1_620_000,
    action: 'ADD',
    reason: '"Thanh Hung tt hoa don 488 va 489"',
  },
  {
    invoiceNo: '489',
    serialNo: 'C26TGA',
    bankRef: '8683CXbM-87lIr7ODq',
    amount: 1_080_000,
    action: 'ADD',
    reason: '"Thanh Hung tt hoa don 488 va 489"',
  },
  ...(
    [
      ['947', 5_604_800],
      ['943', 1_500_800],
      ['946', 1_313_200],
    ] as const
  ).map(
    ([invoiceNo, amount]): NetoffFixTarget => ({
      invoiceNo,
      serialNo: 'C26TGA',
      bankRef: '8681cN0C-89ikJDKZr',
      amount,
      action: 'ADD',
      reason: 'ĐẶNG BÁ THÀNH 8.418.800, xe 51K51869',
    }),
  ),
];

/**
 * Plan B, đợt 2 (anh duyệt 2026-12-10), HĐ WO/GSM:
 *  - dòng 03/06 "50h38145" đang cấn trừ nhầm HĐ 486 (xe 50H41455), chuyển sang HĐ 1016 (xe 50H38145);
 *  - dòng 05/06 Hồng Viễn Thành "12173" cấn trừ HĐ 1078 (xe 50E12173).
 */
export const INVOICE_NETOFF_FIX_WO_TARGETS: readonly NetoffFixTarget[] = [
  {
    invoiceNo: '486',
    serialNo: 'C26TGA',
    bankRef: 'FT26154832029001',
    amount: 1_080_000,
    action: 'REMOVE',
    reason:
      'nội dung sao kê "50h38145" là xe của HĐ 1016; HĐ 486 là xe 50H41455 (QT S52801-WO-26-03-09-014)',
  },
  {
    invoiceNo: '1016',
    serialNo: 'C26TGA',
    bankRef: 'FT26154832029001',
    amount: 1_080_000,
    action: 'ADD',
    reason: 'xe 50H38145, nội dung sao kê "50h38145"',
  },
  {
    invoiceNo: '1078',
    serialNo: 'C26TGA',
    bankRef: 'FT26156398635517',
    amount: 1_080_000,
    action: 'ADD',
    reason: 'xe 50E12173 (QT S52801-WO-26-05-29-003), nội dung sao kê "12173"',
  },
];

/**
 * Plan B, đợt 3 (anh duyệt 2026-12-10): dòng 07/11 Nguyễn Thanh Sơn (QR) cấn trừ HĐ 2156 (WO, xe 50E09986).
 * Không liên quan garage nên không ghi chú nối (anh yêu cầu xóa ghi chú).
 */
export const INVOICE_NETOFF_FIX_NONGARAGE_TARGETS: readonly NetoffFixTarget[] =
  [
    {
      invoiceNo: '2156',
      serialNo: 'C26TGA',
      bankRef: 'FT26311807893092',
      amount: 1_080_000,
      action: 'ADD',
      reason:
        'anh xác nhận 10/12/2026: dòng QR Nguyễn Thanh Sơn trả HĐ 2156 (WO)',
    },
  ];

/** Set không ghi ghi chú `[PB-WO]` lên HĐ và sao kê. */
export const NETOFF_FIX_SETS_WITHOUT_NOTES: readonly string[] = [
  'main',
  'nongarage',
];

export const INVOICE_NETOFF_FIX_SETS: Record<
  string,
  readonly NetoffFixTarget[]
> = {
  main: INVOICE_NETOFF_FIX_TARGETS,
  wo: INVOICE_NETOFF_FIX_WO_TARGETS,
  nongarage: INVOICE_NETOFF_FIX_NONGARAGE_TARGETS,
};
