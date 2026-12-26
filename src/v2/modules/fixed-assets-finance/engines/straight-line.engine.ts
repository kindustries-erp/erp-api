import { addMonths } from './period.engine';

/** Phần của thẻ mà công thức cần. Tiền tính bằng đồng. */
export interface ChargeableAsset {
  originalCost: number;
  accumulated: number;
  months: number | null;
  chargedMonths: number;
  monthlyAmount: number;
  startPeriod: string | null;
  chargedThrough: string | null;
}

const cents = (v: number): number => Math.round(v * 100);
const fromCents = (v: number): number => v / 100;

/** Số tiền mỗi tháng, làm tròn đồng, ít nhất 1đ: giá trị còn lại chia số tháng còn lại. */
export function monthlyAmountOf(
  remaining: number,
  remainingMonths: number,
): number {
  if (remainingMonths <= 0 || remaining <= 0) return 0;
  return Math.max(1, Math.round(remaining / remainingMonths));
}

export const remainingOf = (
  a: Pick<ChargeableAsset, 'originalCost' | 'accumulated'>,
): number => fromCents(cents(a.originalCost) - cents(a.accumulated));

export const isFullyCharged = (
  a: Pick<ChargeableAsset, 'originalCost' | 'accumulated'>,
): boolean => remainingOf(a) <= 0;

/** Số trích của tháng kế tiếp. Tháng cuối nhận hết phần còn lại nên tổng đúng bằng giá gốc. */
export function nextCharge(asset: ChargeableAsset): number {
  const rest = remainingOf(asset);
  if (rest <= 0) return 0;
  const left = (asset.months ?? 0) - asset.chargedMonths;
  return left <= 1 ? rest : Math.min(asset.monthlyAmount, rest);
}

/** Tháng tiếp theo phải tính của thẻ; null khi đã trích hết hoặc chưa đưa vào dùng. */
export function nextPeriodOf(asset: ChargeableAsset): string | null {
  if (!asset.startPeriod || isFullyCharged(asset)) return null;
  return asset.chargedThrough
    ? addMonths(asset.chargedThrough, 1)
    : asset.startPeriod;
}

export type PeriodDue = 'DUE' | 'LATER' | 'DONE' | 'MISSING_PRIOR';

/** Thẻ có phải tính trong kỳ không. `MISSING_PRIOR`: còn tháng trước chưa chốt, không được nhảy tháng. */
export function periodDue(asset: ChargeableAsset, period: string): PeriodDue {
  const next = nextPeriodOf(asset);
  if (!next) return 'DONE';
  if (next === period) return 'DUE';
  if (next < period) return 'MISSING_PRIOR';
  return asset.chargedThrough ? 'DONE' : 'LATER';
}
