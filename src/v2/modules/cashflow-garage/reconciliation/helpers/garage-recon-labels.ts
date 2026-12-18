import type { CashflowVoucherStatus } from '@/v2/core/data/cashflow-vouchers';

/** Nhãn trong file ↔ mã lưu DB. Giữ khớp nhãn web (`garageCaseVouchers.locale.ts`). */
export const GARAGE_RECON_TYPE_LABELS = {
  RECEIPT: 'Thu',
  PAYMENT: 'Chi',
} as const;

export const GARAGE_RECON_PAYER_LABELS = { KH: 'KH', BH: 'BH' } as const;

/** Trạng thái chọn được khi điền file (không có Đã hủy). */
export const GARAGE_RECON_STATUS_LABELS: Record<
  Exclude<CashflowVoucherStatus, 'CANCELLED'>,
  string
> = {
  PAID: 'Đã thu chi',
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  EXPECTED: 'Dự kiến',
};

export const GARAGE_RECON_CANCELLED_LABEL = 'Đã hủy';

export function statusLabel(status: string | null | undefined): string {
  if (status === 'CANCELLED') return GARAGE_RECON_CANCELLED_LABEL;
  return (
    GARAGE_RECON_STATUS_LABELS[
      status as keyof typeof GARAGE_RECON_STATUS_LABELS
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
