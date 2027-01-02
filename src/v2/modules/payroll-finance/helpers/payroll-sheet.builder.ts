import { splitCost } from '@/v2/core/engines/allocation';
import {
  calendarWorkDays,
  computePayslip,
  type PayTerms,
  sumAttendance,
} from '@/v2/core/engines/payroll';
import type {
  PayrollBranch,
  PayrollEmployee,
  PayrollLine,
  PayrollSheet,
  PayrollTotals,
  ProfileRow,
} from '../payroll.types';
import { viMonth } from './payroll-period.helper';
import type {
  ActiveSetting,
  PayEntry,
  PayItemRow,
  PaySheetRow,
} from './payroll.sql';

export interface SheetSource {
  month: string;
  branch: PayrollBranch;
  branchNames: Map<string, string>;
  setting: ActiveSetting;
  sheet: PaySheetRow | null;
  employees: PayrollEmployee[];
  profiles: Map<string, ProfileRow>;
  entries: PayEntry[];
  items: PayItemRow[];
  /** Người đã báo phiếu lương có sai sót mà HCNS chưa gửi lại. */
  disputed: string[];
}

const termsOf = (p: ProfileRow): PayTerms => ({
  baseSalary: p.baseSalary,
  insured: p.insured,
  insuranceSalary: p.insuranceSalary,
  allowances: p.allowances,
  dependents: p.dependents,
  taxMethod: p.taxMethod,
});

const groupBy = <T extends { employeeId: string }>(rows: T[]) => {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.employeeId);
    if (list) list.push(row);
    else map.set(row.employeeId, [row]);
  }
  return map;
};

export function sumTotals(lines: PayrollLine[]): PayrollTotals {
  const total = (pick: (line: PayrollLine) => number) =>
    lines.reduce((sum, line) => sum + pick(line), 0);
  return {
    employees: lines.length,
    gross: total((l) => l.result.gross),
    employeeInsurance: total((l) => l.result.insurance.employeeTotal),
    employerInsurance: total((l) => l.result.insurance.employerTotal),
    tax: total((l) => l.result.tax),
    deductions: total((l) => l.result.deductions),
    net: total((l) => l.result.net),
    employerCost: total((l) => l.result.employerCost),
  };
}

/** Tính bảng lương nháp của một chi nhánh từ hồ sơ, công và khoản phát sinh đang có. */
export function buildSheet(source: SheetSource): PayrollSheet {
  const { month, branch, setting, sheet } = source;
  const standardDays = sheet?.standardDays ?? calendarWorkDays(month);
  const entries = groupBy(source.entries);
  const items = groupBy(source.items);

  const lineOf = (
    employee: PayrollEmployee,
    profile: ProfileRow,
  ): PayrollLine => {
    const attendance = sumAttendance(
      month,
      entries.get(employee.employeeId) ?? [],
    );
    const own = (items.get(employee.employeeId) ?? []).map(
      ({ kind, amount, note }) => ({ kind, amount, note }),
    );
    const terms = termsOf(profile);
    const result = computePayslip(
      {
        terms,
        standardDays,
        workDays: attendance.work,
        overtime: attendance.overtime,
        items: Object.fromEntries(own.map((i) => [i.kind, i.amount])),
      },
      setting.rules,
    );
    const costs = splitCost(
      result.employerCost,
      { branchId: branch.id, expenseAccountId: '' },
      profile.costSplits.map((s) => ({ ...s, expenseAccountId: null })),
    ).map(({ branchId, amount }) => ({
      branchId,
      branchName: source.branchNames.get(branchId) ?? '',
      amount,
    }));
    return { ...employee, terms, attendance, items: own, result, costs };
  };

  const lines = source.employees.flatMap((employee) => {
    const profile = source.profiles.get(employee.employeeId);
    return profile?.branchId === branch.id ? [lineOf(employee, profile)] : [];
  });
  const missing = source.employees.filter(
    (e) => !source.profiles.has(e.employeeId),
  );
  return {
    period: month,
    branch,
    runId: null,
    status: 'DRAFT',
    lockedAt: null,
    standardDays,
    rules: setting.rules,
    lines,
    missing,
    blockers: blockersOf(source, lines),
    totals: sumTotals(lines),
    journal: null,
  };
}

function blockersOf(source: SheetSource, lines: PayrollLine[]): string[] {
  const { month, branch, setting, sheet } = source;
  const blockers: string[] = [];
  if (!lines.length) blockers.push('Chưa có nhân viên nào có hồ sơ lương');
  if (sheet?.status !== 'LOCKED') {
    blockers.push(`Bảng công ${branch.name} tháng ${viMonth(month)} chưa chốt`);
  }
  const paid = new Set(lines.map((l) => l.employeeId));
  const openElsewhere = new Set(
    source.entries
      .filter(
        (e) =>
          paid.has(e.employeeId) &&
          e.sheetStatus === 'DRAFT' &&
          e.sheetBranchId !== branch.id,
      )
      .map((e) => e.branchName),
  );
  for (const name of openElsewhere) {
    blockers.push(
      `Có người làm thêm ở ${name} mà bảng công ${name} tháng ${viMonth(month)} chưa chốt`,
    );
  }
  if (!setting.approved) {
    blockers.push(
      `Mức pháp định áp dụng từ ${viMonth(setting.month)} chưa được duyệt`,
    );
  }
  const disputed = lines.filter((l) => source.disputed.includes(l.employeeId));
  if (disputed.length) {
    blockers.push(
      `Còn khiếu nại phiếu lương: ${disputed.map((l) => l.fullName).join(', ')}`,
    );
  }
  const negative = lines.filter((l) => l.result.net < 0);
  if (negative.length) {
    blockers.push(
      `Thực lĩnh âm: ${negative.map((l) => l.fullName).join(', ')}`,
    );
  }
  return blockers;
}
