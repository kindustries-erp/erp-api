import {
  compareReconciliationSteps,
  type ReconCompareEntry,
} from './reconciliation-compare.engine';

const entry = (
  key: string,
  before: string | null,
  after: string | null,
  money = false,
): ReconCompareEntry => ({
  key,
  entityCode: `E-${key}`,
  linkCode: null,
  field: 'note',
  money,
  before,
  after,
  beforeLabel: before && `nhãn ${before}`,
  afterLabel: after && `nhãn ${after}`,
});
const step = (batchId: string, ...entries: ReconCompareEntry[]) => ({
  batchId,
  entries,
});

describe('compareReconciliationSteps', () => {
  it('thêm, đổi, gỡ, giữ nguyên', () => {
    const rows = compareReconciliationSteps([
      step(
        '1',
        entry('doi', null, 'a'),
        entry('go', 'x', 'y'),
        entry('giu', null, 'z'),
      ),
      step(
        '2',
        entry('doi', 'a', 'b'),
        entry('go', 'y', null),
        entry('them', null, 'n'),
      ),
    ]);
    expect(rows.map((r) => [r.key, r.kind, r.from, r.to])).toEqual([
      ['doi', 'CHANGED', 'a', 'b'],
      ['go', 'REMOVED', 'y', null],
      ['giu', 'SAME', 'z', 'z'],
      ['them', 'ADDED', null, 'n'],
    ]);
    expect(rows[0]).toMatchObject({ fromLabel: 'nhãn a', toLabel: 'nhãn b' });
  });

  it('cộng dồn các lần ở giữa, kể cả hoàn tác về như cũ', () => {
    const [row] = compareReconciliationSteps([
      step('1', entry('k', null, 'a')),
      step('hoàn tác', entry('k', 'a', null)),
      step('3', entry('k', null, 'a')),
    ]);
    expect(row).toMatchObject({ kind: 'SAME', outsideEdit: false });
    expect(row.edits.map((e) => e.batchId)).toEqual(['1', 'hoàn tác', '3']);
  });

  it('lần đầu không đụng tới thì lấy giá trị trước lần sửa đầu tiên sau đó', () => {
    const [row] = compareReconciliationSteps([
      step('1'),
      step('2', entry('k', 'cũ', 'mới')),
    ]);
    expect(row).toMatchObject({ kind: 'CHANGED', from: 'cũ', to: 'mới' });
  });

  it('giá trị trước khi ghi khác lần ghi liền trước: có người sửa ngoài đối soát', () => {
    const [row] = compareReconciliationSteps([
      step('1', entry('k', null, 'a')),
      step('2', entry('k', 'ngoài', 'c')),
    ]);
    expect(row).toMatchObject({ from: 'a', to: 'c', outsideEdit: true });
  });

  it('tiền so theo số: 0 là chưa có, 1000 bằng 1000.00', () => {
    const [row] = compareReconciliationSteps([
      step('1', entry('k', '0.00', '1000', true)),
      step('2', entry('k', '1000.00', '0', true)),
    ]);
    expect(row).toMatchObject({
      kind: 'REMOVED',
      from: '1000.00',
      to: null,
      toLabel: null,
      outsideEdit: false,
    });
  });
});
