/**
 * Bước `reclassify` (D13, D14): đổi nội dung phiếu chi cũ sang 6.1/6.2/6.3 hoặc `12`, theo file kế toán
 * đã xác nhận. Hàm thuần: kiểm từng dòng yêu cầu với phiếu hiện có. Mã phiếu không thấy thì bỏ qua và báo;
 * dòng sai (khác phiếu dịch vụ, khác số tiền, vượt số hoa hồng, nội dung lạ) thì từ chối, script không
 * ghi gì khi còn dòng bị từ chối.
 */
import {
  COMMISSION_MONEY_TOLERANCE,
  getKgaraCommissionKind,
  type KgaraCommissions,
} from '@/kgara-api-core/utils/kgara-commission.util';

export const OUTSIDE_CASE_CONTENT = '12. Chi ngoài phiếu dịch vụ';

export const RECLASSIFY_TARGETS = [
  '6.1. HH môi giới',
  '6.2. HH giám định viên',
  '6.3. HH chung',
  OUTSIDE_CASE_CONTENT,
] as const;

export interface ReclassifyRequest {
  /** Dòng trong file (1 là tiêu đề). */
  line: number;
  voucherCode: string;
  caseCode: string;
  amount: number;
  toContent: string;
  /** Nội dung hiện tại phải đúng giá trị này (nếu có). */
  fromContent: string | null;
}

export interface ReclassifyVoucher {
  id: string;
  voucherCode: string;
  voucherType: string;
  paymentStatus: string | null;
  paymentContent: string | null;
  amount: number;
  caseId: string | null;
  caseCode: string | null;
  dues: KgaraCommissions;
  /** Đã trả cho cùng loại hoa hồng trên phiếu dịch vụ, không tính phiếu này: theo nội dung đích. */
  otherPaidByContent: Record<string, number>;
}

export type ReclassifyOutcome =
  | 'CHANGE'
  | 'ALREADY'
  | 'NOT_FOUND'
  | 'BAD_TARGET'
  | 'NOT_PAID_PAYMENT'
  | 'CASE_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'FROM_MISMATCH'
  | 'NO_COMMISSION'
  | 'OVER_COMMISSION'
  | 'DUPLICATE';

export interface ReclassifyItem {
  request: ReclassifyRequest;
  voucher: ReclassifyVoucher | null;
  outcome: ReclassifyOutcome;
}

/** Bỏ qua, không chặn ghi. */
export const RECLASSIFY_SKIPS: ReadonlyArray<ReclassifyOutcome> = [
  'ALREADY',
  'NOT_FOUND',
];

const differs = (a: number, b: number) =>
  Math.abs(a - b) > COMMISSION_MONEY_TOLERANCE;

function judge(
  r: ReclassifyRequest,
  v: ReclassifyVoucher | undefined,
  claimed: Map<string, number>,
): ReclassifyOutcome {
  if (!(RECLASSIFY_TARGETS as readonly string[]).includes(r.toContent)) {
    return 'BAD_TARGET';
  }
  if (!v) return 'NOT_FOUND';
  if (v.paymentContent?.trim() === r.toContent) return 'ALREADY';
  if (v.voucherType !== 'PAYMENT' || v.paymentStatus !== 'PAID') {
    return 'NOT_PAID_PAYMENT';
  }
  if (!v.caseId || v.caseCode !== r.caseCode) return 'CASE_MISMATCH';
  if (differs(v.amount, r.amount)) return 'AMOUNT_MISMATCH';
  if (r.fromContent && v.paymentContent?.trim() !== r.fromContent) {
    return 'FROM_MISMATCH';
  }
  const kind = getKgaraCommissionKind(r.toContent);
  if (!kind) return 'CHANGE';
  const due = v.dues[kind];
  if (!(due > 0)) return 'NO_COMMISSION';
  const key = `${v.caseId}|${r.toContent}`;
  const used =
    (v.otherPaidByContent[r.toContent] ?? 0) + (claimed.get(key) ?? 0);
  if (used + v.amount > due + COMMISSION_MONEY_TOLERANCE) {
    return 'OVER_COMMISSION';
  }
  claimed.set(key, (claimed.get(key) ?? 0) + v.amount);
  return 'CHANGE';
}

export function planReclassify(
  requests: ReclassifyRequest[],
  vouchers: ReclassifyVoucher[],
): ReclassifyItem[] {
  const byCode = new Map(vouchers.map((v) => [v.voucherCode, v]));
  const seen = new Set<string>();
  const claimed = new Map<string, number>();
  return requests.map((request) => {
    const voucher = byCode.get(request.voucherCode) ?? null;
    if (seen.has(request.voucherCode)) {
      return { request, voucher, outcome: 'DUPLICATE' };
    }
    seen.add(request.voucherCode);
    return {
      request,
      voucher,
      outcome: judge(request, voucher ?? undefined, claimed),
    };
  });
}

const HEADER = ['voucher_code', 'case_code', 'amount', 'to_content'];

/**
 * Đọc file CSV (phân cách `,`, giá trị có dấu phẩy thì đặt trong `"`): cột bắt buộc `voucher_code`,
 * `case_code`, `amount`, `to_content`; tùy chọn `from_content`. Dòng trống và dòng bắt đầu `#` (kể cả trước
 * dòng tiêu đề) bỏ qua.
 */
export function parseReclassifyCsv(text: string): ReclassifyRequest[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() && !l.trim().startsWith('#'));
  const split = (line: string) =>
    [...line.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)]
      .slice(0, -1)
      .map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim());
  const header = split(lines[start] ?? '').map((h) => h.toLowerCase());
  const missing = HEADER.filter((h) => !header.includes(h));
  if (missing.length) {
    throw new Error(`File reclassify thiếu cột: ${missing.join(', ')}`);
  }
  const col = (cells: string[], name: string) =>
    header.includes(name) ? (cells[header.indexOf(name)] ?? '') : '';
  return lines.flatMap((raw, i) => {
    if (i <= start || !raw.trim() || raw.trim().startsWith('#')) return [];
    const cells = split(raw);
    const amount = Number(col(cells, 'amount').replace(/[.\s]/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error(
        `Dòng ${i + 1}: số tiền "${col(cells, 'amount')}" không hợp lệ.`,
      );
    }
    return [
      {
        line: i + 1,
        voucherCode: col(cells, 'voucher_code'),
        caseCode: col(cells, 'case_code'),
        amount,
        toContent: col(cells, 'to_content'),
        fromContent: col(cells, 'from_content') || null,
      },
    ];
  });
}
