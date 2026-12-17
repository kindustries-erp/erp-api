import { worksAtBranch } from './employee-branch.rules';

describe('worksAtBranch', () => {
  it.each([
    [['b1', 'b2'], 'b2', true],
    [['b1'], 'b2', false],
    [[], 'b2', true],
    [['b1'], null, true],
    [['b1'], undefined, true],
  ])('branchIds=%j, chi nhánh=%p → %p', (branchIds, branchId, expected) => {
    expect(worksAtBranch({ branchIds }, branchId)).toBe(expected);
  });
});
