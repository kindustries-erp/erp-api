import { wouldCreateAccountCycle } from './account-tree.helper';

const tree = new Map<string, string | null>([
  ['root', null],
  ['child', 'root'],
  ['leaf', 'child'],
]);

describe('wouldCreateAccountCycle', () => {
  it('chặn tự làm cha và đặt cha là con cháu', () => {
    expect(wouldCreateAccountCycle('root', 'root', tree)).toBe(true);
    expect(wouldCreateAccountCycle('root', 'leaf', tree)).toBe(true);
  });

  it('cho phép cha hợp lệ và bỏ cha', () => {
    expect(wouldCreateAccountCycle('leaf', 'root', tree)).toBe(false);
    expect(wouldCreateAccountCycle('leaf', null, tree)).toBe(false);
  });

  it('dừng khi dữ liệu cũ đã có vòng', () => {
    const broken = new Map([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(wouldCreateAccountCycle('x', 'a', broken)).toBe(true);
  });
});
