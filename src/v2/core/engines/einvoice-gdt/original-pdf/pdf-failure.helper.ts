/**
 * Loại lỗi khi tải PDF gốc:
 * - `retryable`: lỗi tạm (mạng, timeout, HTTP 5xx/429), job tải bù sẽ thử lại.
 * - `manual`: cần người dùng tải tay (WAF, captcha, cần phiên, thiếu adapter hoặc mã tra cứu, thiếu XML).
 * - `not_found`: cổng NCC báo không có hóa đơn với mã tra cứu này.
 */
export type PdfFailKind = 'retryable' | 'manual' | 'not_found';

export const PDF_FAIL_KINDS: readonly PdfFailKind[] = [
  'retryable',
  'manual',
  'not_found',
];

/** Giữ khớp với backfill trong migration `AddFinanceInvoicePdfDiagnostics20261218170000`. */
const NOT_FOUND_PATTERNS = [/không tìm thấy hóa đơn/i, /không tồn tại/i];
const MANUAL_PATTERNS = [
  /WAF/i,
  /cloudflare/i,
  /captcha/i,
  /xác thực phiên/i,
  /xác minh trực tiếp/i,
  /chưa có adapter/i,
  /không có XML/i,
  /không đọc được tệp XML/i,
  /thiếu mã/i,
  /không phải PDF/i,
];

export interface PdfFailureInput {
  failKind?: PdfFailKind;
  /** Lỗi không khắc phục bằng thử lại (vd: thiếu API key bộ giải captcha). */
  fatal?: boolean;
  error?: string | null;
}

/** Phân loại lỗi tải PDF: loại adapter báo trước, sau đó `fatal`, rồi theo nội dung lỗi; còn lại coi là lỗi tạm. */
export function classifyPdfFailure(input: PdfFailureInput): PdfFailKind {
  if (input.failKind) return input.failKind;
  if (input.fatal) return 'manual';
  const text = input.error ?? '';
  if (NOT_FOUND_PATTERNS.some((p) => p.test(text))) return 'not_found';
  if (MANUAL_PATTERNS.some((p) => p.test(text))) return 'manual';
  return 'retryable';
}
