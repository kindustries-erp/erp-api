import type {
  ReconEntityCurrent,
  ReconEntitySnapshot,
  ReconFields,
} from '../contracts/reconciliation-file-core.contract';
import { diffEntityRows } from './reconciliation-entity-diff.engine';

const fields = (over: ReconFields = {}): ReconFields => ({
  amount: '300.00',
  content: '1. KH thanh toán',
  ...over,
});

const snapshot: ReconEntitySnapshot[] = [
  { entityId: 'v1', groupId: 'c1', fields: fields() },
  { entityId: 'v2', groupId: 'c2', fields: fields({ amount: '50.00' }) },
];

const current = (
  over: Partial<{ v1: ReconFields | null; v2: ReconFields | null }> = {},
  groups: [string, string[]][] = [
    ['c1', ['v1']],
    ['c2', ['v2']],
  ],
): ReconEntityCurrent => {
  const entities = new Map<string, ReconFields>();
  const v1 = over.v1 === undefined ? fields() : over.v1;
  const v2 = over.v2 === undefined ? fields({ amount: '50.00' }) : over.v2;
  if (v1) entities.set('v1', v1);
  if (v2) entities.set('v2', v2);
  return { entities, groups: new Map(groups) };
};

const unchanged = [
  { rowNumber: 2, entityId: 'v1', groupId: 'c1', fields: fields() },
  {
    rowNumber: 5,
    entityId: 'v2',
    groupId: 'c2',
    fields: fields({ amount: '50.00' }),
  },
];

describe('diffEntityRows', () => {
  it('file không đổi, hệ thống không đổi: không có thay đổi', () => {
    expect(
      diffEntityRows({
        snapshot,
        uploaded: unchanged,
        creates: [],
        current: current(),
      }),
    ).toEqual([]);
  });

  it('dòng mới → CREATE theo thứ tự dòng; nhóm không đổi thì không xung đột', () => {
    const out = diffEntityRows({
      snapshot,
      uploaded: unchanged,
      creates: [
        { rowNumber: 6, groupId: 'c2', fields: fields({ amount: '10.00' }) },
        { rowNumber: 3, groupId: 'c1', fields: fields({ amount: '20.00' }) },
      ],
      current: current(),
    });
    expect(out.map((c) => [c.id, c.kind, c.groupId, c.conflict])).toEqual([
      ['create:3', 'CREATE', 'c1', false],
      ['create:6', 'CREATE', 'c2', false],
    ]);
    expect(out[0].fields).toEqual(fields({ amount: '20.00' }));
  });

  it('nhóm có phiếu mới, phiếu đổi hoặc mất sau lúc tải: CREATE xung đột', () => {
    const create = [{ rowNumber: 3, groupId: 'c1', fields: fields() }];
    const added = diffEntityRows({
      snapshot,
      uploaded: unchanged,
      creates: create,
      current: current({}, [
        ['c1', ['v1', 'v9']],
        ['c2', ['v2']],
      ]),
    });
    expect(added[0].conflict).toBe(true);
    const edited = diffEntityRows({
      snapshot,
      uploaded: unchanged,
      creates: create,
      current: current({ v1: fields({ amount: '1.00' }) }),
    });
    expect(edited.find((c) => c.kind === 'CREATE')?.conflict).toBe(true);
  });

  it('ô khác ảnh chụp → MISMATCH từng ô; xung đột khi hệ thống cũng đổi ô đó', () => {
    const uploaded = [
      {
        ...unchanged[0],
        fields: fields({ amount: '400.00', content: '2. Tất toán' }),
      },
      unchanged[1],
    ];
    const out = diffEntityRows({
      snapshot,
      uploaded,
      creates: [],
      current: current({ v1: fields({ amount: '350.00' }) }),
    });
    expect(
      out.map((c) => [c.id, c.before, c.after, c.current, c.conflict]),
    ).toEqual([
      ['mismatch:v1:amount', '300.00', '400.00', '350.00', true],
      [
        'mismatch:v1:content',
        '1. KH thanh toán',
        '2. Tất toán',
        '1. KH thanh toán',
        false,
      ],
    ]);
  });

  it('file xóa dòng phiếu → MISSING; hệ thống cũng mất thì xung đột', () => {
    const out = diffEntityRows({
      snapshot,
      uploaded: [unchanged[0]],
      creates: [],
      current: current(),
    });
    expect(out).toEqual([
      expect.objectContaining({
        id: 'missing:v2',
        kind: 'MISSING',
        current: 'present',
        conflict: false,
      }),
    ]);
    const gone = diffEntityRows({
      snapshot,
      uploaded: [unchanged[0]],
      creates: [],
      current: current({ v2: null }),
    });
    expect(gone[0]).toMatchObject({ current: null, conflict: true });
  });
});
