import type { OvertimeHours } from './attendance-day.engine';

/** Một bậc thuế: phần thu nhập tính thuế tới `upTo` chịu `rate` phần trăm; bậc cuối `upTo` là null. */
export interface TaxBracket {
  upTo: number | null;
  rate: number;
}

/** Tỷ lệ phần trăm trên mức đóng. */
export interface InsuranceRates {
  social: number;
  health: number;
  unemployment: number;
}

export interface EmployerRates extends InsuranceRates {
  /** Tai nạn lao động, bệnh nghề nghiệp. */
  accident: number;
  /** Kinh phí công đoàn; 0 khi công ty chưa đóng. */
  union: number;
}

/** Phần tiền tăng ca không tính thuế: không miễn, miễn phần trả thêm, miễn toàn bộ. */
export const OVERTIME_EXEMPTIONS = ['NONE', 'PREMIUM', 'ALL'] as const;
export type OvertimeExemption = (typeof OVERTIME_EXEMPTIONS)[number];

/** Mức pháp định áp cho một kỳ lương. */
export interface StatutorySettings {
  employee: InsuranceRates;
  employer: EmployerRates;
  /** Trần mức đóng BHXH, BHYT (và TNLĐ, công đoàn). */
  socialCap: number;
  unemploymentCap: number;
  /** Mức đóng thấp nhất, chỉ dùng để cảnh báo. */
  insuranceFloor: number;
  personalDeduction: number;
  dependentDeduction: number;
  brackets: TaxBracket[];
  /** Khấu trừ thẳng cho người chưa có hợp đồng dài hạn. */
  flatTaxRate: number;
  flatTaxThreshold: number;
  overtimeRates: OvertimeHours;
  overtimeExemption: OvertimeExemption;
  /** Không hưởng lương từ số ngày này trở lên thì tháng đó không đóng bảo hiểm. */
  unpaidDaysNoInsurance: number;
}

/** Lỗi của bộ mức, `null` khi dùng được. */
export function statutoryError(s: StatutorySettings): string | null {
  if (!s.brackets.length) return 'Biểu thuế phải có ít nhất một bậc';
  let previous = 0;
  for (const [index, bracket] of s.brackets.entries()) {
    const last = index === s.brackets.length - 1;
    if (last !== (bracket.upTo === null)) {
      return 'Chỉ bậc thuế cuối cùng được để trống mức trên';
    }
    if (bracket.upTo !== null && bracket.upTo <= previous) {
      return 'Mức trên của các bậc thuế phải tăng dần';
    }
    previous = bracket.upTo ?? previous;
  }
  return null;
}
