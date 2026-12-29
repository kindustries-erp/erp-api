export type SyncOutcome =
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'stale'
  | 'rejected';

/** Kết quả chung của một chứng từ có nhiều sổ: lấy kết quả đáng chú ý nhất. */
const OUTCOME_RANK: SyncOutcome[] = [
  'unchanged',
  'rejected',
  'stale',
  'updated',
  'created',
];
export const strongerOutcome = (a: SyncOutcome, b: SyncOutcome): SyncOutcome =>
  OUTCOME_RANK.indexOf(b) > OUTCOME_RANK.indexOf(a) ? b : a;
