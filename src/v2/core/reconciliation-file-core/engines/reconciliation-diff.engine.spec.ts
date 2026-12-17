import type {
  ReconSnapshotRow,
  ReconUploadedRow,
} from '../contracts/reconciliation-file-core.contract';
import { diffReconciliation } from './reconciliation-diff.engine';

const snap: ReconSnapshotRow[] = [
  { key: 1, entityId: 'e1', linkId: 'a', amount: 100, fields: { note: null } },
  { key: 2, entityId: 'e1', linkId: 'b', amount: 50, fields: { note: null } },
  { key: 3, entityId: 'e2', linkId: null, amount: null, fields: { note: 'x' } },
];

const row = (patch: Partial<ReconUploadedRow>): ReconUploadedRow => ({
  rowNumber: 2,
  key: 1,
  entityId: 'e1',
  linkId: 'a',
  amount: 100,
  note: null,
  fields: { note: null },
  ...patch,
});
const unchanged = [
  row({}),
  row({ rowNumber: 3, key: 2, linkId: 'b', amount: 50 }),
  row({
    rowNumber: 4,
    key: 3,
    entityId: 'e2',
    linkId: null,
    amount: null,
    fields: { note: 'x' },
  }),
];

const current = (links: [string, number][] = [], note = 'x') => ({
  links: new Map<string, number>([['e1|a', 100], ['e1|b', 50], ...links]),
  fields: new Map([
    ['e1', { note: null }],
    ['e2', { note }],
  ]),
});

const diff = (uploaded: ReconUploadedRow[], now = current()) =>
  diffReconciliation({ snapshot: snap, uploaded, current: now });

const brief = (uploaded: ReconUploadedRow[], now = current()) =>
  diff(uploaded, now).changes.map((c) => [
    c.kind,
    c.linkId ?? c.field,
    c.after,
  ]);

describe('diffReconciliation', () => {
  it('không đổi gì thì không có thay đổi, kể cả khi hệ thống đã đổi', () => {
    expect(diff(unchanged, current([['e1|a', 70]], 'mới'))).toEqual({
      changes: [],
      errors: [],
    });
  });

  it('đổi số, thêm, nhập 0 để gỡ, sửa nhãn', () => {
    expect(
      brief([
        row({ amount: 80 }),
        row({ rowNumber: 3, key: 2, linkId: 'b', amount: 0 }),
        row({ rowNumber: 5, key: 2, linkId: 'c', amount: 20 }),
        row({
          rowNumber: 4,
          key: 3,
          entityId: 'e2',
          linkId: null,
          amount: null,
          fields: { note: 'y' },
        }),
      ]),
    ).toEqual([
      ['LINK_CHANGE', 'a', '80.00'],
      ['LINK_REMOVE', 'b', '0.00'],
      ['LINK_ADD', 'c', '20.00'],
      ['FIELD', 'note', 'y'],
    ]);
  });

  it('xóa trống hoặc đổi ô hóa đơn là gỡ; xóa cả dòng thì bỏ qua', () => {
    expect(brief([row({ linkId: null, amount: null })])).toEqual([
      ['LINK_REMOVE', 'a', '0.00'],
    ]);
    expect(brief([row({ linkId: 'c' })])).toEqual([
      ['LINK_REMOVE', 'a', '0.00'],
      ['LINK_ADD', 'c', '100.00'],
    ]);
    expect(brief([])).toEqual([]);
  });

  it('chép dòng rồi đổi hóa đơn ở bản chép thì chỉ thêm', () => {
    expect(
      brief([...unchanged, row({ rowNumber: 9, linkId: 'c', amount: 10 })]),
    ).toEqual([['LINK_ADD', 'c', '10.00']]);
  });

  it('hệ thống đã đổi đúng ô đó thì báo xung đột; đã đúng ý thì bỏ qua', () => {
    const edited = [row({ amount: 80 })];
    expect(diff(edited, current([['e1|a', 90]])).changes[0]).toMatchObject({
      conflict: true,
      current: '90.00',
    });
    expect(diff(edited, current([['e1|a', 80]])).changes).toEqual([]);
  });

  it('báo lỗi dòng: thiếu số, số âm, trùng hóa đơn, hai giá trị nhãn', () => {
    const messages = diff([
      row({ amount: null }),
      row({ rowNumber: 3 }),
      row({ rowNumber: 4, linkId: null, amount: 5, fields: { note: 'p' } }),
      row({ rowNumber: 5, linkId: 'c', amount: -1, fields: { note: 'q' } }),
    ]).errors.map((e) => e.rowNumber);
    expect(messages).toEqual([2, 3, 4, 5, 5]);
  });
});
