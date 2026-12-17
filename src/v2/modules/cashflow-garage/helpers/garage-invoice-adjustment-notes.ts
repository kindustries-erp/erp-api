/**
 * Ghi chú trên HĐ khách của phiếu garage có HH chung (Plan A, KINDU-3911): HH chung trừ khỏi phải thu khách
 * nên HĐ cần được điều chỉnh giảm cho khớp. Hàm thuần, không đụng DB.
 */
export interface InvoiceAdjustmentTarget {
  caseCode: string;
  invoiceNo: string;
  /** Tổng HĐ khách hiện tại. */
  invoiceTotal: number;
  /** HH chung của phiếu, số cần giảm trên HĐ. */
  reduceBy: number;
}

export const ADJUSTMENT_NOTE_MARKER = '[ĐC-HH]';

const vnd = (n: number) => n.toLocaleString('vi-VN');

/** Nội dung ghi chú; bắt đầu bằng marker để chạy lại không ghi trùng. */
export function buildAdjustmentNote(t: InvoiceAdjustmentTarget): string {
  const after = Math.max(0, t.invoiceTotal - t.reduceBy);
  return `${ADJUSTMENT_NOTE_MARKER} Cần lập HĐ điều chỉnh giảm ${vnd(t.reduceBy)} (HH chung), còn ${vnd(after)} để khớp phải thu khách của phiếu ${t.caseCode}.`;
}

/** Ghi chú mới cho HĐ: giữ ghi chú cũ, thay phần marker cũ nếu có. */
export function mergeAdjustmentNote(
  current: string | null,
  t: InvoiceAdjustmentTarget,
): string {
  const note = buildAdjustmentNote(t);
  const kept = (current ?? '')
    .split('\n')
    .filter((l) => !l.startsWith(ADJUSTMENT_NOTE_MARKER))
    .join('\n')
    .trim();
  return kept ? `${kept}\n${note}` : note;
}

/** Đã duyệt 09/12/2026. HĐ khách của 4 phiếu; số tiền lấy từ HĐ và HH chung đã đối chiếu. */
export const INVOICE_ADJUSTMENT_TARGETS: InvoiceAdjustmentTarget[] = [
  {
    caseCode: 'GR-PDV2607-0067',
    invoiceNo: '1414',
    invoiceTotal: 1510200,
    reduceBy: 1300000,
  },
  {
    caseCode: 'GR-PDV2608-0006',
    invoiceNo: '1445',
    invoiceTotal: 4031640,
    reduceBy: 1833000,
  },
  {
    caseCode: 'GR-PDV2608-0026',
    invoiceNo: '1447',
    invoiceTotal: 2496880,
    reduceBy: 1496880,
  },
  {
    caseCode: 'GR-PDV2609-0051',
    invoiceNo: '1768',
    invoiceTotal: 2914920,
    reduceBy: 500000,
  },
];
