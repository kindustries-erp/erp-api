import { splitCost } from '@/v2/core/engines/allocation';
import { insuranceOf, progressiveTax } from './insurance-tax.engine';
import { computePayslip, type PayslipInput } from './payslip.engine';
import { type StatutorySettings, statutoryError } from './statutory.types';

const settings: StatutorySettings = {
  employee: { social: 8, health: 1.5, unemployment: 1 },
  employer: { social: 17, health: 3, unemployment: 1, accident: 0.3, union: 0 },
  socialCap: 50_600_000,
  unemploymentCap: 114_000_000,
  insuranceFloor: 5_700_000,
  personalDeduction: 15_500_000,
  dependentDeduction: 6_200_000,
  brackets: [
    { upTo: 10_000_000, rate: 5 },
    { upTo: 30_000_000, rate: 10 },
    { upTo: 60_000_000, rate: 20 },
    { upTo: 100_000_000, rate: 30 },
    { upTo: null, rate: 35 },
  ],
  flatTaxRate: 10,
  flatTaxThreshold: 2_000_000,
  overtimeRates: { weekday: 150, restDay: 200, holiday: 300 },
  overtimeExemption: 'NONE',
  unpaidDaysNoInsurance: 14,
};

/** Ví dụ trong plan: 24/26 công, tăng ca 10 giờ, hoa hồng 3 triệu, đã ứng 2 triệu. */
const input = (over: Partial<PayslipInput> = {}): PayslipInput => ({
  terms: {
    baseSalary: 15_000_000,
    insured: true,
    insuranceSalary: 15_000_000,
    allowances: [
      { name: 'Tiền ăn', amount: 1_000_000, taxable: true, byWorkDays: false },
    ],
    dependents: 0,
    taxMethod: 'PROGRESSIVE',
  },
  standardDays: 26,
  workDays: 24,
  overtime: { weekday: 10, restDay: 0, holiday: 0 },
  items: { COMMISSION: 3_000_000, ADVANCE: 2_000_000 },
  ...over,
});
const terms = (over: Partial<PayslipInput['terms']>) => ({
  ...input().terms,
  ...over,
});

describe('phiếu lương', () => {
  it('ví dụ trong plan ra đúng từng đồng', () => {
    const slip = computePayslip(input(), settings);
    expect(slip).toMatchObject({
      salary: 13_846_154,
      overtimePay: 1_081_731,
      gross: 18_927_885,
      taxable: 1_852_885,
      tax: 92_644,
      net: 15_260_241,
      employerCost: 22_122_885,
      warnings: [],
    });
    expect(slip.insurance).toMatchObject({
      employeeTotal: 1_575_000,
      employerTotal: 3_195_000,
    });
    const shares = [
      { branchId: 'dt', expenseAccountId: null, percent: 60 },
      { branchId: 'lvl', expenseAccountId: null, percent: 40 },
    ];
    const own = { branchId: 'dt', expenseAccountId: '' };
    expect(
      splitCost(slip.employerCost, own, shares).map((p) => p.amount),
    ).toEqual([13_273_731, 8_849_154]);
  });

  it('vắng không lương từ 14 ngày: không đóng bảo hiểm tháng đó và có cảnh báo', () => {
    const at = (workDays: number) =>
      computePayslip(input({ workDays }), settings);
    expect(at(12.5).insurance.employeeTotal).toBe(1_575_000);
    expect(at(12).insurance.employeeTotal).toBe(0);
    expect(at(12).warnings).toContain('INSURANCE_SKIPPED');
    expect(at(0).warnings).toContain('NO_ATTENDANCE');
  });

  it('công vượt công chuẩn chỉ trả đủ lương tháng, có cảnh báo', () => {
    const slip = computePayslip(input({ workDays: 27 }), settings);
    expect(slip.salary).toBe(15_000_000);
    expect(slip.warnings).toEqual(['WORK_OVER_STANDARD']);
  });

  it('khấu trừ thẳng 10% từ ngưỡng; không tham gia bảo hiểm thì không cảnh báo mức đóng', () => {
    const flat = (baseSalary: number) =>
      computePayslip(
        input({
          terms: terms({
            baseSalary,
            insured: false,
            insuranceSalary: 0,
            allowances: [],
            taxMethod: 'FLAT',
          }),
          workDays: 26,
          overtime: { weekday: 0, restDay: 0, holiday: 0 },
          items: {},
        }),
        settings,
      );
    expect(flat(6_000_000)).toMatchObject({
      tax: 600_000,
      net: 5_400_000,
      warnings: [],
    });
    expect(flat(1_900_000).tax).toBe(0);
  });

  it('phụ cấp miễn thuế, phụ cấp theo công, người phụ thuộc, phần tăng ca trả thêm', () => {
    const slip = computePayslip(
      input({
        terms: terms({
          dependents: 1,
          baseSalary: 26_000_000,
          allowances: [
            { name: 'Ăn', amount: 1_300_000, taxable: false, byWorkDays: true },
          ],
        }),
        items: {},
      }),
      { ...settings, overtimeExemption: 'PREMIUM' },
    );
    expect(slip.allowanceTotal).toBe(1_200_000);
    // 125.000 đ/giờ: trả 1.875.000, phần trả thêm 625.000 không tính thuế
    expect(slip.overtimePay).toBe(1_875_000);
    expect(slip.exempt).toBe(1_825_000);
    expect(slip.taxable).toBe(
      24_000_000 + 1_250_000 - 1_575_000 - 15_500_000 - 6_200_000,
    );
  });

  it('khoản trừ lớn hơn thu nhập thì báo thực lĩnh âm', () => {
    const slip = computePayslip(
      input({ items: { ADVANCE: 30_000_000 } }),
      settings,
    );
    expect(slip.net).toBeLessThan(0);
    expect(slip.warnings).toContain('NEGATIVE_NET');
  });
});

describe('bảo hiểm và thuế', () => {
  it('áp trần riêng cho BHXH, BHYT và BHTN', () => {
    const at = insuranceOf(120_000_000, settings);
    expect(at.employee).toEqual({
      social: 4_048_000,
      health: 759_000,
      unemployment: 1_140_000,
    });
  });

  it.each([
    [0, 0],
    [10_000_000, 500_000],
    [30_000_000, 2_500_000],
    [60_000_000, 8_500_000],
    [110_000_000, 24_000_000],
  ])('thuế lũy tiến của %d là %d', (taxable, tax) => {
    expect(progressiveTax(taxable, settings.brackets)).toBe(tax);
  });

  it('biểu thuế phải tăng dần và chỉ bậc cuối để trống', () => {
    const of = (brackets: StatutorySettings['brackets']) =>
      statutoryError({ ...settings, brackets });
    expect(of(settings.brackets)).toBeNull();
    expect(of([])).toContain('ít nhất');
    expect(of([{ upTo: 10, rate: 5 }])).toContain('bậc thuế cuối');
    expect(
      of([
        { upTo: 10, rate: 5 },
        { upTo: 5, rate: 10 },
        { upTo: null, rate: 20 },
      ]),
    ).toContain('tăng dần');
  });
});
