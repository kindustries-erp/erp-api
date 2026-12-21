import type { CashflowVoucherStatus } from '@/v2/core/data/cashflow-vouchers';

/** Nhãn trong file ↔ mã lưu DB. Giữ khớp nhãn web (`garageCaseVouchers.locale.ts`). */
export const RECONCILIATION_GARAGE_TYPE_LABELS = {
  RECEIPT: 'Thu',
  PAYMENT: 'Chi',
} as const;

export const RECONCILIATION_GARAGE_PAYER_LABELS = {
  KH: 'KH',
  BH: 'BH',
} as const;

/** Trạng thái chọn được khi điền file (không có Đã hủy). */
export const RECONCILIATION_GARAGE_STATUS_LABELS: Record<
  Exclude<CashflowVoucherStatus, 'CANCELLED'>,
  string
> = {
  PAID: 'Đã thu chi',
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  EXPECTED: 'Dự kiến',
};

export const RECONCILIATION_GARAGE_CANCELLED_LABEL = 'Đã hủy';

export function statusLabel(status: string | null | undefined): string {
  if (status === 'CANCELLED') return RECONCILIATION_GARAGE_CANCELLED_LABEL;
  return (
    RECONCILIATION_GARAGE_STATUS_LABELS[
      status as keyof typeof RECONCILIATION_GARAGE_STATUS_LABELS
    ] ?? ''
  );
}

/** Tra ngược nhãn → mã; so khớp không phân biệt hoa thường và khoảng trắng thừa. */
export function codeOfLabel<K extends string>(
  labels: Record<K, string>,
  text: string | number | null | undefined,
): K | null {
  const wanted = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!wanted) return null;
  const hit = (Object.keys(labels) as K[]).find(
    (k) => labels[k].toLowerCase() === wanted || k.toLowerCase() === wanted,
  );
  return hit ?? null;
}
