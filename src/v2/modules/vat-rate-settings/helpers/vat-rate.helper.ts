import type { EntityManager } from 'typeorm';
import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';
import { VatRateSetting } from '../entities/vat-rate-setting.entity';

type VatRateRow = Pick<VatRateSetting, 'rate' | 'effectiveFrom'>;

/** Ngày Việt Nam `YYYY-MM-DD` của một thời điểm. */
export const vnDay = (at: Date): string =>
  toVnWall(at).toISOString().slice(0, 10);

/**
 * Mức áp dụng vào `day`: mức mới nhất có ngày bắt đầu không sau `day`. Ngày trước mọi mức thì lấy mức đầu tiên.
 * Chưa cài mức nào thì `null`.
 */
export function pickVatRate(
  rows: ReadonlyArray<VatRateRow>,
  day: string,
): number | null {
  const sorted = [...rows].sort((a, b) =>
    a.effectiveFrom < b.effectiveFrom ? 1 : -1,
  );
  const row =
    sorted.find((r) => r.effectiveFrom <= day) ?? sorted[sorted.length - 1];
  return row ? Number(row.rate) : null;
}

/**
 * Thuế suất VAT mặc định vào ngày của `at` (bỏ trống là hôm nay), đọc trong transaction của người gọi.
 * Chỉ dùng cho dòng chưa có thuế suất; dòng đã nhập thuế thì giữ nguyên.
 */
export async function findDefaultVatRate(
  m: EntityManager,
  at?: Date | string | null,
): Promise<number | null> {
  const rows = await m.find(VatRateSetting, { where: { isDeleted: false } });
  return pickVatRate(rows, vnDay(at ? new Date(at) : new Date()));
}
