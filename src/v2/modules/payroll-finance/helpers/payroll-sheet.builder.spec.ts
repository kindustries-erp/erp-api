import { SEED_SETTINGS } from '@/migrations/20270102100000-create-payroll-finance';
import type { StatutorySettings } from '@/v2/core/engines/payroll';
import type { ProfileRow } from '../payroll.types';
import { buildSheet, type SheetSource } from './payroll-sheet.builder';

const person = (employeeId: string) => ({
  employeeId,
  employeeCode: employeeId.toUpperCase(),
  fullName: `Người ${employeeId}`,
  employmentType: 'OFFICIAL',
});
const profile = (
  employeeId: string,
  over: Partial<ProfileRow> = {},
): [string, ProfileRow] => [
  employeeId,
  {
    id: `p-${employeeId}`,
    employeeId,
    branchId: 'dt',
    effectiveFrom: '2027-01',
    baseSalary: 26_000_000,
    insured: false,
    insuranceSalary: 0,
    allowances: [],
    dependents: 0,
    taxMethod: 'NONE',
    costSplits: [],
    note: null,
    ...over,
  },
];
const entry = (day: number, over = {}) => ({
  employeeId: 'a',
  day,
  code: 'X' as const,
  overtimeHours: 0,
  sheetStatus: 'LOCKED' as const,
  sheetBranchId: 'dt',
  branchName: 'Đào Trí',
  ...over,
});
const source = (over: Partial<SheetSource> = {}): SheetSource => ({
  month: '2027-01',
  branch: { id: 'dt', code: 'ĐT', name: 'Đào Trí' },
  branchNames: new Map([
    ['dt', 'Đào Trí'],
    ['lvl', 'Lê Văn Lương'],
  ]),
  setting: {
    rules: SEED_SETTINGS[0].rules as StatutorySettings,
    approved: true,
    month: '2027-01',
  },
  sheet: { status: 'LOCKED', standardDays: 26 },
  employees: [person('a')],
  profiles: new Map([profile('a')]),
  entries: [entry(4)],
  items: [],
  disputed: [],
  ...over,
});

describe('bảng lương nháp', () => {
  it('cộng công ở mọi chi nhánh, trả ở một nơi, chia chi phí theo tỷ lệ', () => {
    const sheet = buildSheet(
      source({
        profiles: new Map([
          profile('a', {
            costSplits: [
              { branchId: 'dt', percent: 60 },
              { branchId: 'lvl', percent: 40 },
            ],
          }),
        ]),
        entries: [
          entry(4),
          entry(5, { sheetBranchId: 'lvl', branchName: 'Lê Văn Lương' }),
        ],
      }),
    );
    expect(sheet.lines[0].result.salary).toBe(2_000_000);
    expect(sheet.lines[0].costs).toEqual([
      { branchId: 'dt', branchName: 'Đào Trí', amount: 1_200_000 },
      { branchId: 'lvl', branchName: 'Lê Văn Lương', amount: 800_000 },
    ]);
    expect(sheet.blockers).toEqual([]);
    expect(sheet.totals).toMatchObject({ employees: 1, net: 2_000_000 });
  });

  it('người do nơi khác trả không nằm trong bảng và không bị coi là thiếu hồ sơ', () => {
    const sheet = buildSheet(
      source({
        employees: [person('a'), person('b'), person('c')],
        profiles: new Map([profile('a'), profile('b', { branchId: 'lvl' })]),
      }),
    );
    expect(sheet.lines.map((l) => l.employeeId)).toEqual(['a']);
    expect(sheet.missing.map((e) => e.employeeId)).toEqual(['c']);
  });

  it('nêu đủ việc còn thiếu trước khi chốt', () => {
    const { blockers } = buildSheet(
      source({
        setting: { ...source().setting, approved: false },
        disputed: ['a', 'khong-o-bang-nay'],
        sheet: null,
        entries: [
          entry(5, {
            sheetStatus: 'DRAFT',
            sheetBranchId: 'lvl',
            branchName: 'Lê Văn Lương',
          }),
        ],
        items: [
          { employeeId: 'a', kind: 'ADVANCE', amount: 9_000_000, note: null },
        ],
      }),
    );
    expect(blockers).toHaveLength(5);
    expect(blockers.join('\n')).toMatch(
      /Bảng công Đào Trí[\s\S]*Lê Văn Lương[\s\S]*chưa được duyệt[\s\S]*khiếu nại phiếu lương: Người a[\s\S]*Thực lĩnh âm: Người a/,
    );
    expect(buildSheet(source({ profiles: new Map() })).blockers[0]).toContain(
      'Chưa có nhân viên nào',
    );
  });
});
