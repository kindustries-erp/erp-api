import type { DataSource } from 'typeorm';
import type { ProfileInput } from '../payroll.types';
import { PayrollProfileService } from './payroll-profile.service';

const DT = '11111111-1111-4111-8111-111111111111';
const LVL = '22222222-2222-4222-8222-222222222222';
const all = { actorId: 'u1', allowedBranchIds: null };
const input = (over: Partial<ProfileInput> = {}): ProfileInput => ({
  employeeId: 'e1',
  branchId: DT,
  effectiveFrom: '2027-02',
  baseSalary: 10,
  insured: true,
  insuranceSalary: 8,
  allowances: [],
  dependents: 0,
  taxMethod: 'NONE',
  costSplits: [],
  ...over,
});

interface State {
  member?: boolean;
  paying?: string[];
  latest?: string | null;
  found?: object | null;
}
function setup(state: State = {}) {
  const saved: Record<string, unknown>[] = [];
  const locks: unknown[] = [];
  const m = {
    query: (text: string, params: unknown[] = []) => {
      if (text.includes('pg_advisory')) {
        locks.push(params[0]);
        return Promise.resolve([]);
      }
      if (text.includes('AS member'))
        return Promise.resolve([{ member: state.member ?? true }]);
      if (text.includes('max(period)'))
        return Promise.resolve([{ month: state.latest ?? null }]);
      if (text.includes('SELECT DISTINCT branch_id'))
        return Promise.resolve((state.paying ?? []).map((id) => ({ id })));
      return Promise.resolve([{ id: DT }, { id: LVL }]);
    },
    findOne: () => Promise.resolve(state.found ?? null),
    create: (_e: unknown, row: object) => ({ ...row }),
    save: (row: Record<string, unknown>) => {
      saved.push(row);
      return Promise.resolve({ id: 'p1', ...row });
    },
  };
  const service = new PayrollProfileService({
    manager: m,
    transaction: (run: (x: unknown) => unknown) => run(m),
  } as unknown as DataSource);
  return { service, saved, locks };
}

describe('PayrollProfileService', () => {
  it('tháng mới thì thêm bản mới, trùng tháng thì sửa bản cũ', async () => {
    const added = setup();
    await added.service.save(input({ note: '  ' }), all);
    expect(added.saved[0]).toMatchObject({
      effectiveFrom: '2027-02-01',
      note: null,
      updatedBy: 'u1',
    });
    const found = { id: 'old' };
    const edited = setup({ found });
    await edited.service.save(input({ insured: false }), all);
    expect(edited.saved[0]).toBe(found);
    expect(found).toMatchObject({ insuranceSalary: 0 });
  });

  it('chuyển chi nhánh trả lương: khóa cả hai nơi, người ngoài quyền bị chặn', async () => {
    const ok = setup({ paying: [LVL] });
    await ok.service.save(input(), all);
    expect(ok.locks).toEqual([`payroll:${DT}`, `payroll:${LVL}`]);
    await expect(
      setup({ paying: [LVL] }).service.save(input(), {
        actorId: null,
        allowedBranchIds: [DT],
      }),
    ).rejects.toThrow('không chuyển được');
  });

  it.each<[string, State, Partial<ProfileInput>]>([
    ['chưa thuộc chi nhánh', { member: false }, {}],
    ['Đã chốt lương tháng 02/2027', { latest: '2027-02' }, {}],
    ['phải có mức đóng', {}, { insuranceSalary: 0 }],
    [
      'Mỗi loại phụ cấp',
      {},
      {
        allowances: ['Tiền ăn', 'tiền ăn '].map((name) => ({
          name,
          amount: 1,
          taxable: true,
          byWorkDays: false,
        })),
      },
    ],
    ['100', {}, { costSplits: [{ branchId: DT, percent: 60 }] }],
  ])('chặn: %s', async (message, state, over) => {
    const { service, saved } = setup(state);
    await expect(service.save(input(over), all)).rejects.toThrow(message);
    expect(saved).toEqual([]);
  });

  it('xóa mềm, không xóa bản đã dùng để chốt', async () => {
    const found = { id: 'p1', branchId: DT, effectiveFrom: '2027-02-01' };
    await expect(
      setup({ found: { ...found }, latest: '2027-02' }).service.remove(
        'p1',
        all,
      ),
    ).rejects.toThrow('Đã chốt');
    const { service, saved } = setup({ found, latest: '2027-01' });
    await service.remove('p1', all);
    expect(saved[0]).toMatchObject({ isDeleted: true, updatedBy: 'u1' });
  });
});
