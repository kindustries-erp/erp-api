import type { StatutorySettings, TaxBracket } from './statutory.types';

const dong = (n: number) => Math.round(n);
const percent = (base: number, rate: number) => dong((base * rate) / 100);

export interface InsuranceAmounts {
  /** Mức đóng BHXH, BHYT sau khi áp trần. */
  base: number;
  employee: { social: number; health: number; unemployment: number };
  employer: {
    social: number;
    health: number;
    unemployment: number;
    accident: number;
    union: number;
  };
  employeeTotal: number;
  employerTotal: number;
}

const sum = (parts: Record<string, number>) =>
  Object.values(parts).reduce((total, n) => total + n, 0);

/** Bảo hiểm của một tháng theo mức đóng; mức 0 là tháng không đóng. */
export function insuranceOf(
  salary: number,
  s: StatutorySettings,
): InsuranceAmounts {
  const base = Math.min(salary, s.socialCap);
  const unemploymentBase = Math.min(salary, s.unemploymentCap);
  const employee = {
    social: percent(base, s.employee.social),
    health: percent(base, s.employee.health),
    unemployment: percent(unemploymentBase, s.employee.unemployment),
  };
  const employer = {
    social: percent(base, s.employer.social),
    health: percent(base, s.employer.health),
    unemployment: percent(unemploymentBase, s.employer.unemployment),
    accident: percent(base, s.employer.accident),
    union: percent(base, s.employer.union),
  };
  return {
    base,
    employee,
    employer,
    employeeTotal: sum(employee),
    employerTotal: sum(employer),
  };
}

/** Thuế lũy tiến từng phần trên thu nhập tính thuế tháng. */
export function progressiveTax(
  taxable: number,
  brackets: TaxBracket[],
): number {
  let tax = 0;
  let from = 0;
  for (const { upTo, rate } of brackets) {
    if (taxable <= from) break;
    tax += ((Math.min(taxable, upTo ?? taxable) - from) * rate) / 100;
    from = upTo ?? taxable;
  }
  return dong(tax);
}

/** Khấu trừ thẳng trên tổng thu nhập chịu thuế; dưới ngưỡng thì không khấu trừ. */
export const flatTax = (income: number, s: StatutorySettings): number =>
  income >= s.flatTaxThreshold ? percent(income, s.flatTaxRate) : 0;
