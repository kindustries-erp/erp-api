import type {
  PostingDefaults,
  PostingEntryRecord,
  PostingLine,
} from '../contracts/posting-flow-core.contract';
import { entryRefusal } from './posting-approval';
import { strongerOutcome } from './posting-outcome';

const defaults = {
  tempAccountIds: ['tmp'],
  splitAccountIds: ['split'],
  parentAccountIds: ['parent'],
} as PostingDefaults;

const line = (accountId: string, debit: number, credit: number) =>
  ({ accountId, debit, credit, description: '' }) as PostingLine;

const entry = (patch: Partial<PostingEntryRecord> = {}) =>
  ({
    id: 'e1',
    status: 'PENDING',
    lines: [line('a', 100, 0), line('b', 0, 100)],
    ...patch,
  }) as PostingEntryRecord;

describe('entryRefusal', () => {
  it('bút toán chờ duyệt, cân và dùng tài khoản chi tiết thì đạt', () => {
    expect(entryRefusal(entry(), defaults)).toBeNull();
  });

  it.each([
    ['NOT_PENDING', { status: 'POSTED' as const }],
    ['UNBALANCED', { lines: [line('a', 100, 0), line('b', 0, 90)] }],
    ['TEMP_ACCOUNT', { lines: [line('tmp', 100, 0), line('b', 0, 100)] }],
    [
      'CHILD_ACCOUNT_MISSING',
      { lines: [line('split', 100, 0), line('b', 0, 100)] },
    ],
    ['PARENT_ACCOUNT', { lines: [line('parent', 100, 0), line('b', 0, 100)] }],
  ])('trả lý do %s', (code, patch) => {
    expect(entryRefusal(entry(patch), defaults)?.[0]).toBe(code);
  });
});

describe('strongerOutcome', () => {
  it('lấy kết quả đáng chú ý hơn, không phụ thuộc thứ tự', () => {
    expect(strongerOutcome('unchanged', 'created')).toBe('created');
    expect(strongerOutcome('created', 'stale')).toBe('created');
    expect(strongerOutcome('stale', 'stale')).toBe('stale');
  });
});
