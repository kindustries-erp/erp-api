/**
 * Cổng ghi chung của các bước `fix-garage-commission` (hàm thuần). Khác `getWriteGuard`: ghi ở MỌI DB
 * đều cần `--confirm=<tên DB>` (không dựa vào tên DB có chữ "production"), và mọi số `--expect-<khóa>`
 * lấy từ dry-run phải khớp số tính lại trong transaction ghi.
 */
export class CommissionFixGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CommissionFixGuardError';
  }
}

export const argValue = (argv: string[], name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** Sai lệch cho phép khi so số tiền (làm tròn numeric). */
const MONEY_EPSILON = 0.5;

export interface CommissionFixMode {
  write: boolean;
  message: string;
}

/** `--apply` chỉ có hiệu lực khi kèm `--confirm` đúng tên DB; `--dry-run` luôn thắng. */
export function resolveCommissionFixMode(
  argv: string[],
  dbName: string,
): CommissionFixMode {
  if (argv.includes('--dry-run') || !argv.includes('--apply')) {
    return { write: false, message: 'DRY-RUN: không ghi DB.' };
  }
  const confirm = argValue(argv, 'confirm');
  if (confirm !== dbName) {
    throw new CommissionFixGuardError(
      `Ghi cần --confirm=${dbName} (đang là ${confirm ?? 'trống'}).`,
    );
  }
  return { write: true, message: `APPLY: sẽ ghi vào ${dbName}.` };
}

/** Ném lỗi nếu thiếu hoặc lệch bất kỳ số `--expect-<khóa>` nào. */
export function assertExpectations(
  argv: string[],
  actual: Record<string, number>,
): void {
  const problems = Object.entries(actual).flatMap(([key, value]) => {
    const raw = argValue(argv, `expect-${key}`);
    if (raw === undefined) return [`thiếu --expect-${key}=${value}`];
    const expected = Number(raw);
    return Number.isFinite(expected) &&
      Math.abs(expected - value) <= MONEY_EPSILON
      ? []
      : [`--expect-${key}=${raw} nhưng tính lại ra ${value}`];
  });
  if (problems.length) {
    throw new CommissionFixGuardError(
      `Không ghi: ${problems.join('; ')}. Chạy lại dry-run để lấy số mới.`,
    );
  }
}
