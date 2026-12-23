import type { StatementLineDefinition } from '../constants/financial-statement.types';

export const round2 = (v: number): number => Math.round(v * 100) / 100;
export const zeros = (n = 12): number[] => Array.from({ length: n }, () => 0);

/**
 * Tính chỉ tiêu tổng theo `formula`, đi đúng thứ tự catalog (tổng luôn đứng sau các chỉ tiêu con).
 * `values` giữ mảng số theo mã; chỉ tiêu dòng chưa có số thì là 0.
 */
export function applyFormulas(
  lines: readonly StatementLineDefinition[],
  values: Map<string, number[]>,
  width: number,
): void {
  for (const line of lines) {
    if (!values.has(line.code)) values.set(line.code, zeros(width));
    if (!line.formula) continue;
    const out = zeros(width);
    for (const [code, sign] of line.formula) {
      const part = values.get(code) ?? zeros(width);
      for (let i = 0; i < width; i++) out[i] = round2(out[i] + sign * part[i]);
    }
    values.set(line.code, out);
  }
}

/** Quy tắc khớp tiền tố dài nhất của mã TK. */
export function longestPrefix<T extends { prefix: string }>(
  code: string,
  rules: readonly T[],
): T | undefined {
  let best: T | undefined;
  for (const rule of rules) {
    if (
      code.startsWith(rule.prefix) &&
      (!best || rule.prefix.length > best.prefix.length)
    ) {
      best = rule;
    }
  }
  return best;
}
