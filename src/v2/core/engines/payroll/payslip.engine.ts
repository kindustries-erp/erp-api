import type { OvertimeHours } from './attendance-day.engine';
import {
  flatTax,
  type InsuranceAmounts,
  insuranceOf,
  progressiveTax,
} from './insurance-tax.engine';
import type { StatutorySettings } from './statutory.types';

/** Lũy tiến có giảm trừ gia cảnh, khấu trừ thẳng, hoặc không khấu trừ (có cam kết). */
export const TAX_METHODS = ['PROGRESSIVE', 'FLAT', 'NONE'] as const;
export type TaxMethod = (typeof TAX_METHODS)[number];

export const INCOME_KINDS = [
  'COMMISSION',
  'PIECEWORK',
  'BONUS',
  'THIRTEENTH',
  'OTHER_INCOME',
] as const;
export const DEDUCTION_KINDS = [
  'PENALTY',
  'ADVANCE',
  'OTHER_DEDUCTION',
] as const;
export const ITEM_KINDS = [...INCOME_KINDS, ...DEDUCTION_KINDS] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export interface PayAllowance {
  name: string;
  amount: number;
  taxable: boolean;
  /** Tính theo ngày công thực tế thay vì trả trọn tháng. */
  byWorkDays: boolean;
}

export interface PayTerms {
  baseSalary: number;
  insured: boolean;
  insuranceSalary: number;
  allowances: PayAllowance[];
  dependents: number;
  taxMethod: TaxMethod;
}

export interface PayslipInput {
  terms: PayTerms;
  standardDays: number;
  workDays: number;
  overtime: OvertimeHours;
  items: Partial<Record<ItemKind, number>>;
}

export const PAY_WARNINGS = [
  'NO_ATTENDANCE',
  'WORK_OVER_STANDARD',
  'INSURANCE_SKIPPED',
  'INSURANCE_BELOW_FLOOR',
  'INSURANCE_BELOW_SALARY',
  'NEGATIVE_NET',
] as const;
export type PayWarning = (typeof PAY_WARNINGS)[number];

export interface Payslip {
  salary: number;
  overtimePay: number;
  allowanceTotal: number;
  itemIncome: number;
  gross: number;
  exempt: number;
  insurance: InsuranceAmounts;
  taxable: number;
  tax: number;
  deductions: number;
  net: number;
  employerCost: number;
  warnings: PayWarning[];
}

const HOURS_PER_DAY = 8;
const dong = (n: number) => Math.round(n);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Phiếu lương một người một tháng, mọi khoản làm tròn tới đồng ngay khi tính.
 * Phạt, tạm ứng và khoản trừ khác trừ sau thuế nên không làm giảm thu nhập chịu thuế.
 */
export function computePayslip(
  input: PayslipInput,
  s: StatutorySettings,
): Payslip {
  const { terms, standardDays, overtime, items } = input;
  const ratio = Math.min(input.workDays / standardDays, 1);
  const salary = dong(terms.baseSalary * ratio);

  const hourly = terms.baseSalary / standardDays / HOURS_PER_DAY;
  const kinds = Object.keys(overtime) as (keyof OvertimeHours)[];
  const overtimeAt = (rateOf: (kind: keyof OvertimeHours) => number) =>
    dong(
      kinds.reduce((t, k) => t + (hourly * overtime[k] * rateOf(k)) / 100, 0),
    );
  const overtimePay = overtimeAt((k) => s.overtimeRates[k]);
  const overtimeExempt =
    s.overtimeExemption === 'ALL'
      ? overtimePay
      : s.overtimeExemption === 'PREMIUM'
        ? overtimeAt((k) => s.overtimeRates[k] - 100)
        : 0;

  const allowances = terms.allowances.map((a) => ({
    ...a,
    paid: a.byWorkDays ? dong(a.amount * ratio) : a.amount,
  }));
  const allowanceTotal = allowances.reduce((t, a) => t + a.paid, 0);
  const total = (list: readonly ItemKind[]) =>
    list.reduce((t, kind) => t + (items[kind] ?? 0), 0);
  const itemIncome = total(INCOME_KINDS);
  const gross = salary + overtimePay + allowanceTotal + itemIncome;
  const exempt =
    overtimeExempt +
    allowances.reduce((t, a) => t + (a.taxable ? 0 : a.paid), 0);

  const unpaidDays = round2(standardDays - input.workDays);
  const skipped = terms.insured && unpaidDays >= s.unpaidDaysNoInsurance;
  const insurance = insuranceOf(
    terms.insured && !skipped ? terms.insuranceSalary : 0,
    s,
  );

  const income = gross - exempt;
  const relief =
    insurance.employeeTotal +
    s.personalDeduction +
    terms.dependents * s.dependentDeduction;
  const progressive = terms.taxMethod === 'PROGRESSIVE';
  const taxable = progressive ? Math.max(0, income - relief) : income;
  const tax = progressive
    ? progressiveTax(taxable, s.brackets)
    : terms.taxMethod === 'FLAT'
      ? flatTax(income, s)
      : 0;
  const deductions = total(DEDUCTION_KINDS);
  const net = gross - insurance.employeeTotal - tax - deductions;

  const checks: [boolean, PayWarning][] = [
    [input.workDays === 0 && terms.baseSalary > 0, 'NO_ATTENDANCE'],
    [input.workDays > standardDays, 'WORK_OVER_STANDARD'],
    [skipped, 'INSURANCE_SKIPPED'],
    [
      terms.insured && terms.insuranceSalary < s.insuranceFloor,
      'INSURANCE_BELOW_FLOOR',
    ],
    [
      terms.insured &&
        terms.insuranceSalary < Math.min(terms.baseSalary, s.socialCap),
      'INSURANCE_BELOW_SALARY',
    ],
    [net < 0, 'NEGATIVE_NET'],
  ];
  return {
    salary,
    overtimePay,
    allowanceTotal,
    itemIncome,
    gross,
    exempt,
    insurance,
    taxable,
    tax,
    deductions,
    net,
    employerCost: gross + insurance.employerTotal,
    warnings: checks.filter(([hit]) => hit).map(([, code]) => code),
  };
}
