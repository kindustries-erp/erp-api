import type { C12Row, Contribution } from '../social-insurance.types';
import { changesOf, compareC12, matchC12 } from './c12-compare.engine';

const ours = (employeeId: string, base = 15_000_000): Contribution => ({
  employeeId,
  employeeCode: employeeId.toUpperCase(),
  fullName: `Người ${employeeId}`,
  code: null,
  base,
  employee: base * 0.105,
  employer: base * 0.215,
  total: base * 0.32,
});
const c12 = (fullName: string, over: Partial<C12Row> = {}): C12Row => ({
  code: null,
  nationalId: null,
  fullName,
  base: 15_000_000,
  amount: 4_800_000,
  ...over,
});
const person = (
  employeeId: string,
  fullName: string,
  code: string | null = null,
  nationalId: string | null = null,
) => ({ employeeId, fullName, code, nationalId });

describe('nối C12 với nhân viên', () => {
  const people = [
    person('a', 'Lê An', '001'),
    person('b', 'Lê Bình', null, '079'),
    person('c', 'Trần Chi'),
    person('d1', 'Võ Dũng'),
    person('d2', 'Võ Dũng'),
  ];
  const idOf = (row: C12Row) => matchC12([row], people)[0].employeeId;

  it('ưu tiên mã số, rồi CCCD, rồi họ tên duy nhất', () => {
    expect(idOf(c12('Tên gõ sai', { code: '001' }))).toBe('a');
    expect(idOf(c12('Khác', { code: '999', nationalId: '079' }))).toBe('b');
    expect(idOf(c12('  trần   CHI '))).toBe('c');
  });

  it('trùng tên, hoặc cùng tên mà khác mã số, thì không đoán', () => {
    expect(idOf(c12('Võ Dũng'))).toBeNull();
    expect(idOf(c12('Lê An', { code: '555' }))).toBeNull();
  });
});

describe('so C12', () => {
  const row = (employeeId: string | null, over: Partial<C12Row> = {}) => ({
    ...c12(`Người ${employeeId}`, over),
    employeeId,
  });

  it('phân loại thiếu người, thừa người, lệch mức đóng, lệch tiền', () => {
    const result = compareC12(
      ['khop', 'thieu', 'muc', 'tien'].map((id) => ours(id)),
      [
        row('khop', { amount: 4_800_003 }),
        row('muc', { base: 14_000_000 }),
        row('tien', { amount: 4_700_000 }),
        row(null, { code: '777' }),
      ],
      new Map(),
      { thieu: 'đã báo tăng', 'c12:777': 'nghỉ tháng trước' },
    );
    expect(result.map((r) => [r.key, r.status, r.note])).toEqual([
      ['khop', 'MATCH', null],
      ['thieu', 'MISSING', 'đã báo tăng'],
      ['muc', 'BASE_DIFF', null],
      ['tien', 'AMOUNT_DIFF', null],
      ['c12:777', 'EXTRA', 'nghỉ tháng trước'],
    ]);
    expect(result[1].difference).toBe(-4_800_000);
    expect(result[3].difference).toBe(-100_000);
  });

  it('một người nhiều dòng thì cộng tiền; chưa nạp C12 thì không kết luận', () => {
    const [sum] = compareC12(
      [ours('a')],
      [row('a', { amount: 4_000_000 }), row('a', { base: 0, amount: 800_000 })],
      new Map(),
      {},
    );
    expect(sum).toMatchObject({ status: 'MATCH', c12Amount: 4_800_000 });
    expect(compareC12([ours('a')], null, new Map(), {})[0]).toMatchObject({
      status: null,
      difference: null,
    });
  });
});

it('danh sách tăng, giảm, đổi mức đóng', () => {
  expect(
    changesOf(
      [ours('nghi'), ours('doi'), ours('giu')],
      [ours('doi', 16_000_000), ours('giu'), ours('moi')],
    ).map((c) => [c.employeeId, c.kind, c.before, c.after]),
  ).toEqual([
    ['doi', 'BASE_CHANGE', 15_000_000, 16_000_000],
    ['moi', 'INCREASE', 0, 15_000_000],
    ['nghi', 'DECREASE', 15_000_000, 0],
  ]);
});
