import type {
  NetoffError,
  NetoffErrorCode,
  NetoffEvaluation,
  NetoffLine,
  NetoffSource,
  NetoffSourceBalance,
  NetoffTarget,
  NetoffTargetBalance,
} from '../contracts/netoff-flow-core.contract';

export interface NetoffTargetRule {
  pool: string;
  allOrNothing: boolean;
}

export interface NetoffValidationInput {
  lines: NetoffLine[];
  sources: Map<string, NetoffSource>;
  /** Theo loại đích rồi theo id. Mọi đích trong `lines` phải có mặt. */
  targets: Map<string, Map<string, NetoffTarget>>;
  rules: Map<string, NetoffTargetRule>;
  /** `${sourceId}|${pool}` → đã cấn. */
  usedBySource: Map<string, number>;
  /** `${targetType}|${targetId}` → đã cấn. */
  usedByTarget: Map<string, number>;
}

export const toCents = (value: number) => Math.round(value * 100);
const fromCents = (cents: number) => cents / 100;
const money = (cents: number) => fromCents(cents).toLocaleString('vi-VN');

const hasValidAmount = (amount: number) =>
  Number.isFinite(amount) &&
  amount > 0 &&
  Math.abs(amount * 100 - toCents(amount)) < 1e-6;

/**
 * Kiểm một lệnh cấn trừ (thuần, không đụng DB): số dư theo đích và theo hạn mức của nguồn,
 * chiều thu/chi, đích bị chặn, đích chỉ nhận đủ khoản. Trả hết lỗi để màn xem trước hiển thị.
 */
export function evaluateNetoff(input: NetoffValidationInput): NetoffEvaluation {
  const errors: NetoffError[] = [];
  const sources = new Map<string, NetoffSourceBalance>();
  const targets = new Map<string, NetoffTargetBalance>();
  const seen = new Set<string>();
  const fail = (code: NetoffErrorCode, line: NetoffLine, message: string) => {
    errors.push({
      code,
      message,
      sourceId: line.sourceId,
      targetId: line.targetId,
    });
  };

  for (const line of input.lines) {
    const source = input.sources.get(line.sourceId)!;
    const target = input.targets.get(line.targetType)!.get(line.targetId)!;
    const rule = input.rules.get(line.targetType)!;
    const pairKey = `${line.sourceId}|${line.targetType}|${line.targetId}`;

    if (seen.has(pairKey)) {
      fail('DUPLICATE_LINE', line, `${target.code}: trùng dòng cấn trừ`);
      continue;
    }
    seen.add(pairKey);
    if (!hasValidAmount(line.amount)) {
      fail(
        'INVALID_AMOUNT',
        line,
        `${target.code}: số tiền phải lớn hơn 0, tối đa 2 số lẻ`,
      );
      continue;
    }
    if (source.blockedReason) {
      fail('BLOCKED_SOURCE', line, `${source.code}: ${source.blockedReason}`);
    }
    if (target.blockedReason) {
      fail('BLOCKED_TARGET', line, `${target.code}: ${target.blockedReason}`);
    }
    if (source.direction !== target.direction) {
      fail(
        'DIRECTION_MISMATCH',
        line,
        `${target.code}: không cùng chiều thu/chi với ${source.code}`,
      );
    }

    const sourceKey = `${line.sourceId}|${rule.pool}`;
    const sourceBalance = sources.get(sourceKey) ?? {
      sourceId: source.id,
      code: source.code,
      pool: rule.pool,
      amount: source.amount,
      used: input.usedBySource.get(sourceKey) ?? 0,
      adding: 0,
      remaining: 0,
    };
    sourceBalance.adding = fromCents(
      toCents(sourceBalance.adding) + toCents(line.amount),
    );
    sources.set(sourceKey, sourceBalance);

    const targetKey = `${line.targetType}|${line.targetId}`;
    const targetBalance = targets.get(targetKey) ?? {
      targetType: line.targetType,
      targetId: target.id,
      code: target.code,
      payable: target.payable,
      used: input.usedByTarget.get(targetKey) ?? 0,
      adding: 0,
      remaining: 0,
    };
    targetBalance.adding = fromCents(
      toCents(targetBalance.adding) + toCents(line.amount),
    );
    targets.set(targetKey, targetBalance);
  }

  for (const balance of sources.values()) {
    const open = toCents(balance.amount) - toCents(balance.used);
    const left = open - toCents(balance.adding);
    balance.remaining = fromCents(left);
    if (left < 0) {
      const line = input.lines.find((l) => l.sourceId === balance.sourceId)!;
      fail(
        'OVER_SOURCE',
        line,
        `${balance.code}: vượt số tiền còn lại (${money(Math.max(open, 0))})`,
      );
    }
  }

  for (const balance of targets.values()) {
    const open = toCents(balance.payable) - toCents(balance.used);
    const left = open - toCents(balance.adding);
    balance.remaining = fromCents(left);
    const line = input.lines.find((l) => l.targetId === balance.targetId)!;
    if (left < 0) {
      fail(
        'OVER_TARGET',
        line,
        `${balance.code}: vượt số còn phải thanh toán (${money(Math.max(open, 0))})`,
      );
    } else if (left > 0 && input.rules.get(balance.targetType)!.allOrNothing) {
      fail(
        'PARTIAL_NOT_ALLOWED',
        line,
        `${balance.code}: phải cấn đủ ${money(open)}`,
      );
    }
  }

  return {
    errors,
    sources: [...sources.values()],
    targets: [...targets.values()],
  };
}
