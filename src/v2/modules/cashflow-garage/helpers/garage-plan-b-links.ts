/**
 * Plan B (KINDU-3940): ghi chú và nối HĐ ↔ sao kê ↔ phiếu dịch vụ cho đợt cấn trừ ngày 10/12/2026
 * (`garage-invoice-netoff-fix.targets.ts`). Hàm thuần + danh sách đã duyệt, không đụng DB.
 *  - HĐ: ghi `notes`, gán `settlement_order` (số phiếu QT), thêm dòng `kgara_case_linked_invoice`.
 *  - Sao kê: ghi `note`.
 * Ghi chú bắt đầu bằng marker nên chạy lại chỉ thay phần của mình, giữ ghi chú cũ.
 */
export const PLAN_B_NOTE_MARKER = '[Cấn trừ đợt 2]';

/** Giữ các dòng ghi chú cũ; thay dòng marker đã có tại chỗ, chưa có thì thêm cuối. */
export function mergeMarkedNote(
  current: string | null,
  text: string,
  marker: string = PLAN_B_NOTE_MARKER,
): string {
  const line = `${marker} ${text}`;
  const lines = (current ?? '').split('\n');
  const at = lines.findIndex((l) => l.startsWith(marker));
  if (at >= 0) {
    lines[at] = line;
    return lines.filter((l, i) => i === at || !l.startsWith(marker)).join('\n');
  }
  const kept = lines.join('\n').trim();
  return kept ? `${kept}\n${line}` : line;
}

/** Bỏ dòng ghi chú có marker (nếu có), giữ các dòng khác. */
export function removeMarkedNote(
  current: string | null,
  marker: string,
): string | null {
  const kept = (current ?? '')
    .split('\n')
    .filter((l) => !l.startsWith(marker))
    .join('\n')
    .trim();
  return kept || null;
}

export interface PlanBInvoiceLink {
  invoiceNo: string;
  serialNo: string;
  /** Phiếu dịch vụ của HĐ (gán `settlement_order` và nối `kgara_case_linked_invoice`). */
  caseCode: string;
  note: string;
}

export interface PlanBBankNote {
  bankRef: string;
  note: string;
}

const S = 'C26TGA';
const DBT =
  '8681cN0C-89ikJDKZr (09/06/2026, ĐẶNG BÁ THÀNH, 8.418.800 trả HĐ 947 + 943 + 946)';
const TH =
  '8683CXbM-87lIr7ODq (21/03/2026, "Thanh Hung tt hoa don 488 va 489", 2.700.000)';

export const PLAN_B_INVOICE_LINKS: readonly PlanBInvoiceLink[] = [
  {
    invoiceNo: '980',
    serialNo: S,
    caseCode: 'GR-PDV2605-0030',
    note: 'Bị thay thế bởi HĐ 1252. Cấn trừ sao kê FT26152637989980 (01/06/2026, 4.400.000) đã chuyển sang HĐ 1252 ngày 10/12/2026.',
  },
  {
    invoiceNo: '1252',
    serialNo: S,
    caseCode: 'GR-PDV2605-0030',
    note: 'Thay thế HĐ 980, phiếu GR-PDV2605-0030. Cấn trừ sao kê FT26152637989980 (01/06/2026, nội dung "HD 980") 4.400.000.',
  },
  {
    invoiceNo: '488',
    serialNo: S,
    caseCode: 'GR-PDV2603-0020',
    note: `Phiếu GR-PDV2603-0020 (xe 37A71376). Cấn trừ sao kê ${TH}: 1.620.000.`,
  },
  {
    invoiceNo: '489',
    serialNo: S,
    caseCode: 'GR-PDV2602-0027',
    note: `Miễn thường BH, phiếu GR-PDV2602-0027 (xe 37A71376; phần BH là HĐ 467, 4.752.000 + 1.080.000 = 5.832.000). Cấn trừ sao kê ${TH}: 1.080.000. Đã gỡ khỏi sao kê FT26156398635517 ngày 10/12/2026.`,
  },
  {
    invoiceNo: '467',
    serialNo: S,
    caseCode: 'GR-PDV2602-0027',
    note: 'Phần BH BIDV của phiếu GR-PDV2602-0027 (xe 37A71376); miễn thường 1.080.000 ở HĐ 489.',
  },
  {
    invoiceNo: '943',
    serialNo: S,
    caseCode: 'GR-PDV2604-0026-Copy1',
    note: `Phiếu GR-PDV2604-0026-Copy1 (xe 51K51869, sơn cản; cùng HĐ 944, tổng 2.376.000). Cấn trừ sao kê ${DBT}: 1.500.800.`,
  },
  {
    invoiceNo: '944',
    serialNo: S,
    caseCode: 'GR-PDV2604-0026-Copy1',
    note: 'Phiếu GR-PDV2604-0026-Copy1 (xe 51K51869; cùng HĐ 943). Chưa tìm thấy sao kê, chưa thu 875.200 (rà soát 10/12/2026).',
  },
  {
    invoiceNo: '945',
    serialNo: S,
    caseCode: 'GR-PDV2604-0026-Copy2',
    note: 'Phiếu GR-PDV2604-0026-Copy2 (xe 51K51869; cùng HĐ 946). Chưa tìm thấy sao kê, chưa thu 1.062.800 (rà soát 10/12/2026).',
  },
  {
    invoiceNo: '946',
    serialNo: S,
    caseCode: 'GR-PDV2604-0026-Copy2',
    note: `Phiếu GR-PDV2604-0026-Copy2 (xe 51K51869, đồng sơn cabo sau; cùng HĐ 945, tổng 2.376.000). Cấn trừ sao kê ${DBT}: 1.313.200.`,
  },
  {
    invoiceNo: '947',
    serialNo: S,
    caseCode: 'GR-PDV2604-0026-Copy3',
    note: `Phiếu GR-PDV2604-0026-Copy3 (xe 51K51869, sơn cửa, ốp gương, mâm; cùng HĐ 948, tổng 7.506.000). Cấn trừ sao kê ${DBT}: 5.604.800.`,
  },
  {
    invoiceNo: '948',
    serialNo: S,
    caseCode: 'GR-PDV2604-0026-Copy3',
    note: 'Phiếu GR-PDV2604-0026-Copy3 (xe 51K51869; cùng HĐ 947). Chưa tìm thấy sao kê, chưa thu 1.901.200 (rà soát 10/12/2026).',
  },
];

export const PLAN_B_BANK_NOTES: readonly PlanBBankNote[] = [
  {
    bankRef: 'FT26152637989980',
    note: 'Cấn trừ HĐ 1252 (thay thế HĐ 980), phiếu GR-PDV2605-0030.',
  },
  {
    bankRef: '8683CXbM-87lIr7ODq',
    note: 'Cấn trừ HĐ 488 1.620.000 (phiếu GR-PDV2603-0020) và HĐ 489 1.080.000 (phiếu GR-PDV2602-0027), xe 37A71376 Thanh Hưng.',
  },
  {
    bankRef: '8681cN0C-89ikJDKZr',
    note: 'Khách trả, cấn trừ HĐ 947 5.604.800 (phiếu GR-PDV2604-0026-Copy3), HĐ 943 1.500.800 (Copy1), HĐ 946 1.313.200 (Copy2), xe 51K51869.',
  },
  {
    bankRef: 'FT26156398635517',
    note: 'Đã gỡ cấn trừ HĐ 489 ngày 10/12/2026 (nội dung "12173" không nhắc HĐ 489; HĐ 489 đã có sao kê 8683CXbM-87lIr7ODq). Sau đó khớp HĐ 1078 (xe 50E12173), xem dòng [Cấn trừ đợt 2 - WO].',
  },
];
