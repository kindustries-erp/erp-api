import {
  currentValueOf,
  describeChanges,
  toLabelPatches,
  toNetoffCommand,
} from './reconciliation-finance-changes.helper';

const link = {
  kind: 'LINK_CHANGE',
  entityId: 'v1',
  linkId: 'i1',
  field: null,
  before: '400.00',
  after: '0.00',
  current: '400.00',
  note: null,
} as never;

const field = (name: string, after: string | null) =>
  ({
    kind: 'FIELD',
    entityId: 'v1',
    linkId: null,
    field: name,
    before: null,
    after,
    current: null,
  }) as never;

const snapshot = {
  entities: { v1: { locked: { code: 'BNK-1' } } },
  invoices: { 'C-1 · A': { id: 'i1', direction: 'IN' } },
  partners: { 'Công ty A': 'p1' },
  branches: { 'Trụ sở': 'b1', Kho: 'b2' },
} as never;

describe('reconciliation-finance-changes.helper', () => {
  it('đổi id thành chữ hiển thị', () => {
    const [a, b, c] = describeChanges(
      [link, field('branchIds', 'b1,b2'), field('classification', 'OTHER')],
      snapshot,
      new Map(),
    );
    expect(a).toMatchObject({ entityCode: 'BNK-1', linkCode: 'C-1 · A' });
    expect(b.afterLabel).toBe('Trụ sở, Kho');
    expect(c.afterLabel).toBe('Khác');
  });

  it('số đặt về 0 thì chỉ đảo, không ghi dòng mới', () => {
    const pairs = new Map([['v1|i1', { ids: ['a1', 'a2'] }]]);
    expect(toNetoffCommand([link], pairs as never, () => 0)).toEqual({
      lines: [],
      reversalIds: ['a1', 'a2'],
    });
    expect(toNetoffCommand([link], pairs as never, () => 300).lines).toEqual([
      expect.objectContaining({ sourceId: 'v1', amount: 300 }),
    ]);
  });

  it('gom nhãn theo dòng tiền đúng tên trường của DTO', () => {
    const changes = [
      link,
      field('classification', 'OTHER'),
      field('branchIds', null),
    ];
    expect(
      toLabelPatches(changes, (c) => (c as { after: string }).after).get('v1'),
    ).toEqual({ cashflowClassification: 'OTHER', branchIds: [] });
  });

  it('giá trị hiện tại: cặp không còn là 0.00', () => {
    const current = { links: new Map(), fields: new Map() };
    expect(currentValueOf(link, current)).toBe('0.00');
    expect(currentValueOf(field('note', 'x'), current)).toBeNull();
  });
});
