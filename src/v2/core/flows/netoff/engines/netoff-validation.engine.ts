import {
  type DocumentRef,
  type FlowIssue,
  issue,
  toBalance,
} from '@/v2/core/flows/base';

import type {
  NetoffEvaluation,
  NetoffIssueCode,
  NetoffLine,
  NetoffPair,
  NetoffSource,
  NetoffTarget,
} from '../contracts/netoff-flow-core.contract';

export interface NetoffTargetRule {
  pool: string;
  allOrNothing: boolean;
}

export interface NetoffValidationInput {
  sourceType: string;
  lines: NetoffLine[];
  /** Cặp bị đảo trong lệnh: chỉ để trả số dư, không kiểm. */
  reversed?: NetoffPair[];
  sources: Map<string, NetoffSource>;
  /** Theo loại đích rồi theo id. Mọi đích trong `lines` và `reversed` phải có mặt. */
  targets: Map<string, Map<string, NetoffTarget>>;
  rules: Map<string, NetoffTargetRule>;
  /** `${sourceId}|${pool}` → đã cấn. */
  usedBySource: Map<string, number>;
  /** `${targetType}|${targetId}` → đã cấn. */
  usedByTarget: Map<string, number>;
}

interface Tally {
  ref: DocumentRef;
  total: number;
  used: number;
  addingCents: number;
  /** Dòng đầu tiên cấn vào chứng từ; null khi chứng từ chỉ có dòng đảo. */
  rowNumber: number | null;
  allOrNothing: boolean;
}

export const toCents = (value: number) => Math.round(value * 100);
const money = (value: number) => value.toLocaleString('vi-VN');

const hasValidAmount = (amount: number) =>
  Number.isFinite(amount) &&
  amount > 0 &&
  Math.abs(amount * 100 - toCents(amount)) < 1e-6;

export const toSourceRef = (
  sourceType: string,
  source: NetoffSource,
): DocumentRef => ({ type: sourceType, id: source.id, code: source.code });

export const toTargetRef = (
  targetType: string,
  target: NetoffTarget,
): DocumentRef => ({ type: targetType, id: target.id, code: target.code });

/**
 * Kiểm một lệnh cấn trừ (thuần, không đụng DB): số dư theo đích và theo hạn mức của nguồn,
 * chiều thu/chi, đích bị chặn, đích chỉ nhận đủ khoản. Trả hết lỗi để màn xem trước hiển thị.
 */
export function evaluateNetoff(input: NetoffValidationInput): NetoffEvaluation {
  const issues: FlowIssue[] = [];
  const sources = new Map<string, Tally>();
  const targets = new Map<string, Tally>();
  const seen = new Set<string>();
  const fail = (
    code: NetoffIssueCode,
    ref: DocumentRef,
    rowNumber: number | null,
    message: string,
  ) => {
    issues.push(issue(code, `${ref.code}: ${message}`, { ref, rowNumber }));
  };

  const find = (pair: NetoffPair) => ({
    source: input.sources.get(pair.sourceId)!,
    target: input.targets.get(pair.targetType)!.get(pair.targetId)!,
    rule: input.rules.get(pair.targetType)!,
  });

  const tally = (pair: NetoffPair, cents: number, rowNumber: number | null) => {
    const { source, target, rule } = find(pair);
    const add = (
      map: Map<string, Tally>,
      key: string,
      fresh: Pick<Tally, 'ref' | 'total' | 'used' | 'allOrNothing'>,
    ) => {
      const row = map.get(key) ?? { ...fresh, addingCents: 0, rowNumber };
      row.addingCents += cents;
      map.set(key, row);
    };
    const sourceKey = `${source.id}|${rule.pool}`;
    const targetKey = `${pair.targetType}|${target.id}`;
    add(sources, sourceKey, {
      ref: toSourceRef(input.sourceType, source),
      total: source.amount,
      used: input.usedBySource.get(sourceKey) ?? 0,
      allOrNothing: false,
    });
    add(targets, targetKey, {
      ref: toTargetRef(pair.targetType, target),
      total: target.payable,
      used: input.usedByTarget.get(targetKey) ?? 0,
      allOrNothing: rule.allOrNothing,
    });
  };

  input.lines.forEach((line, index) => {
    const row = index + 1;
    const { source, target } = find(line);
    const sourceRef = toSourceRef(input.sourceType, source);
    const targetRef = toTargetRef(line.targetType, target);
    const pairKey = `${line.sourceId}|${line.targetType}|${line.targetId}`;

    if (seen.has(pairKey)) {
      fail('DUPLICATE_LINE', targetRef, row, 'trùng dòng cấn trừ');
      return;
    }
    seen.add(pairKey);
    if (!hasValidAmount(line.amount)) {
      fail(
        'INVALID_AMOUNT',
        targetRef,
        row,
        'số tiền phải lớn hơn 0, tối đa 2 số lẻ',
      );
      return;
    }
    if (source.blockedReason) {
      fail('BLOCKED_SOURCE', sourceRef, row, source.blockedReason);
    }
    if (target.blockedReason) {
      fail('BLOCKED_TARGET', targetRef, row, target.blockedReason);
    }
    if (source.direction !== target.direction) {
      fail(
        'DIRECTION_MISMATCH',
        targetRef,
        row,
        `không cùng chiều thu/chi với ${source.code}`,
      );
    }
    tally(line, toCents(line.amount), row);
  });
  input.reversed?.forEach((pair) => tally(pair, 0, null));

  const close = (
    row: Tally,
    overCode: 'OVER_SOURCE' | 'OVER_TARGET',
    overText: string,
  ) => {
    const { ref, total, used, rowNumber } = row;
    const balance = toBalance(ref, {
      total,
      used,
      adding: row.addingCents / 100,
    });
    const open = (toCents(total) - toCents(used)) / 100;
    // Chứng từ chỉ có dòng đảo thì không kiểm: có thể đã vượt từ trước, đảo là để gỡ.
    if (row.addingCents > 0) {
      if (balance.remaining < 0) {
        const text = `${overText} (${money(Math.max(open, 0))})`;
        fail(overCode, ref, rowNumber, text);
      } else if (balance.remaining > 0 && row.allOrNothing) {
        const text = `phải cấn đủ ${money(open)}`;
        fail('PARTIAL_NOT_ALLOWED', ref, rowNumber, text);
      }
    }
    return balance;
  };

  const balances = [
    ...[...sources.values()].map((row) =>
      close(row, 'OVER_SOURCE', 'vượt số tiền còn lại'),
    ),
    ...[...targets.values()].map((row) =>
      close(row, 'OVER_TARGET', 'vượt số còn phải thanh toán'),
    ),
  ];
  return { issues, balances };
}
