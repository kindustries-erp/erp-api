import {
  currentValueOf,
  describeWith,
  toInvoicePatches,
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

const field = (name: string, after: string | null, entityId = 'v1') =>
  ({
    kind: 'FIELD',
    entityId,
    linkId: null,
    field: name,
    before: null,
    after,
    current: null,
  }) as never;

const names = {
  entity: () => 'BNK-1',
  invoices: new Map([['i1', 'C-1']]),
  partners: new Map<string, string>(),
  branches: new Map([
    ['b1', 'Trụ sở'],
    ['b2', 'Kho'],
  ]),
  invoicePurposes: new Map([['c1', 'Dịch vụ']]),
};

describe('reconciliation-finance-changes.helper', () => {
  it('đổi id thành chữ hiển thị', () => {
    const [a, b, c] = describeWith(
      [link, field('branchIds', 'b1,b2'), field('classification', 'OTHER')],
      names,
    );
    expect(a).toMatchObject({ entityCode: 'BNK-1', linkCode: 'C-1' });
    expect(b.afterLabel).toBe('Trụ sở, Kho');
    expect(c.afterLabel).toBe('Khác');
  });

  it('ô của hóa đơn: hiện số hóa đơn, tên mục đích; gom về cột của hóa đơn, không lẫn sang dòng tiền', () => {
    const changes = [
      field('invoicePurpose', 'c1', 'i1'),
      field('invoiceNote', null, 'i1'),
      field('note', 'a'),
    ];
    expect(describeWith(changes, names)[0]).toMatchObject({
      entityCode: 'C-1',
      afterLabel: 'Dịch vụ',
    });
    expect([...toInvoicePatches(changes, (c) => c.after)]).toEqual([
      ['i1', { categoryId: 'c1', notes: null }],
    ]);
    expect([...toLabelPatches(changes, (c) => c.after).keys()]).toEqual(['v1']);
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
