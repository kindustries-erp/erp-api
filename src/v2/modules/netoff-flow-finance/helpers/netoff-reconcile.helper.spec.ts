import { summarizeNetoffDiffs } from './netoff-reconcile.helper';

const diff = (legacy: number, ledger: number) => ({
  source_id: 's',
  target_id: 'i',
  legacy_amount: legacy,
  ledger_amount: ledger,
  ledger_ids: [],
});

describe('summarizeNetoffDiffs', () => {
  it('phân loại V1_ONLY, V2_ONLY, AMOUNT_DIFF và cộng chênh lệch', () => {
    expect(
      summarizeNetoffDiffs([
        diff(100.1, 0),
        diff(100.2, 0),
        diff(0, 50),
        diff(70, 90),
      ]),
    ).toEqual({
      V1_ONLY: { pairs: 2, delta: 200.3 },
      V2_ONLY: { pairs: 1, delta: -50 },
      AMOUNT_DIFF: { pairs: 1, delta: -20 },
    });
  });
});
