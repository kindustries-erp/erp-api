import { normalizeVietnamese } from '@/v2/core/platform/base/helpers/text-normalize.util';

const LABOR_PREFIX = /^cong(\s|$)/;
const LABOR_HOUR = /\bgio cong\b/;

/**
 * Dòng là "công" khi đơn vị tính là công. Đơn vị nhập tay nhiều biến thể (`Công`, `cõng`,
 * `Công - 1`, `giờ công`) nên so khớp sau khi bỏ dấu và chữ hoa. Không xét loại DV/PT.
 */
export function isLaborUnit(unit: string | null | undefined): boolean {
  const n = normalizeVietnamese(unit);
  if (!n) return false;
  return LABOR_PREFIX.test(n) || LABOR_HOUR.test(n);
}
