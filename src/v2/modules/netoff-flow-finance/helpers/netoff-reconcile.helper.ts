import type { LegacyPairDiff } from '../legacy/legacy-netoff-bridge.adapter';

export type NetoffDiffKind = 'V1_ONLY' | 'V2_ONLY' | 'AMOUNT_DIFF';

export function classifyNetoffDiff(diff: LegacyPairDiff): NetoffDiffKind {
  if (!Number(diff.ledger_amount)) return 'V1_ONLY';
  if (!Number(diff.legacy_amount)) return 'V2_ONLY';
  return 'AMOUNT_DIFF';
}

export function summarizeNetoffDiffs(diffs: LegacyPairDiff[]) {
  const summary: Record<NetoffDiffKind, { pairs: number; delta: number }> = {
    V1_ONLY: { pairs: 0, delta: 0 },
    V2_ONLY: { pairs: 0, delta: 0 },
    AMOUNT_DIFF: { pairs: 0, delta: 0 },
  };
  for (const diff of diffs) {
    const bucket = summary[classifyNetoffDiff(diff)];
    bucket.pairs += 1;
    bucket.delta =
      Math.round(
        (bucket.delta +
          Number(diff.legacy_amount) -
          Number(diff.ledger_amount)) *
          100,
      ) / 100;
  }
  return summary;
}
