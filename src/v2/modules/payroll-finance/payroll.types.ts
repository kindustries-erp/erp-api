import type {
  AttendanceTotals,
  ItemKind,
  PayAllowance,
  Payslip,
  PayTerms,
  StatutorySettings,
  TaxMethod,
} from '@/v2/core/engines/payroll';

export interface PayrollBranch {
  id: string;
  code: string;
  name: string;
}

export interface PayrollEmployee {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  employmentType: string | null;
}

export interface ProfileRow extends PayTerms {
  id: string;
  employeeId: string;
  branchId: string;
  /** `YYYY-MM`. */
  effectiveFrom: string;
  costSplits: { branchId: string; percent: number }[];
  note: string | null;
}

export interface PayrollCost {
  branchId: string;
  branchName: string;
  amount: number;
}

/** Một dòng bảng lương: đầu vào và kết quả, đủ để in phiếu lương. */
export interface PayrollLine extends PayrollEmployee {
  terms: PayTerms;
  attendance: Pick<
    AttendanceTotals,
    'work' | 'paidLeave' | 'holiday' | 'unpaid' | 'overtime' | 'overtimeTotal'
  >;
  items: { kind: ItemKind; amount: number; note: string | null }[];
  result: Payslip;
  costs: PayrollCost[];
}

export interface PayrollTotals {
  employees: number;
  gross: number;
  employeeInsurance: number;
  employerInsurance: number;
  tax: number;
  deductions: number;
  net: number;
  employerCost: number;
}

export interface PayrollSheet {
  period: string;
  branch: PayrollBranch;
  /** `null` khi chưa chốt. */
  runId: string | null;
  status: 'DRAFT' | 'LOCKED';
  lockedAt: Date | null;
  standardDays: number;
  rules: StatutorySettings;
  lines: PayrollLine[];
  /** Nhân viên của chi nhánh chưa có hồ sơ lương ở đâu cả. */
  missing: PayrollEmployee[];
  /** Việc còn thiếu trước khi chốt được. */
  blockers: string[];
  totals: PayrollTotals;
  /** Bút toán lương còn hiệu lực của kỳ đã chốt. */
  journal: { id: string; status: 'PENDING' | 'POSTED' } | null;
}

export const SUMMARY_GROUPS = ['BRANCH', 'MONTH', 'DEPARTMENT'] as const;
export type SummaryGroup = (typeof SUMMARY_GROUPS)[number];

export interface PayrollSummary {
  from: string;
  to: string;
  groupBy: SummaryGroup;
  rows: (PayrollTotals & {
    key: string;
    label: string;
    /** Số kỳ lương đã chốt. */
    runs: number;
    /** Chi phí thực chịu sau khi chia chi nhánh; `null` khi không được xem. */
    costBorne: number | null;
  })[];
}

/** Hồ sơ lương của một nhân viên trong tháng đang xem. */
export interface ProfileListRow extends PayrollEmployee {
  profile: ProfileRow | null;
  /** Tên chi nhánh khác đang trả lương người này; khi đó không kèm số tiền. */
  paidBy: string | null;
}

export interface ProfileInput {
  employeeId: string;
  branchId: string;
  effectiveFrom: string;
  baseSalary: number;
  insured: boolean;
  insuranceSalary: number;
  allowances: PayAllowance[];
  dependents: number;
  taxMethod: TaxMethod;
  costSplits: { branchId: string; percent: number }[];
  note?: string | null;
}

export interface PayrollActor {
  actorId: string | null;
  /** Chi nhánh được phân quyền; `null` là toàn công ty. */
  allowedBranchIds: string[] | null;
}

/** Đã gửi chờ trả lời, đã xác nhận đúng, báo có sai sót. */
export type SlipStatus = 'SENT' | 'CONFIRMED' | 'DISPUTED';

export interface SlipRow {
  employeeId: string;
  status: SlipStatus;
  sentAt: Date;
  answeredAt: Date | null;
  onPaper: boolean;
  reason: string | null;
  reply: string | null;
  /** Số lương đã đổi sau khi gửi, cần gửi lại. */
  stale: boolean;
}

/** Phiếu lương nhân viên tự xem: không có chi phí công ty và phần chia chi nhánh. */
export interface MyPayslip extends Omit<
  SlipRow,
  'employeeId' | 'stale' | 'onPaper'
> {
  id: string;
  period: string;
  branchName: string;
  line: Omit<PayrollLine, 'costs' | 'result'> & {
    result: Omit<PayrollLine['result'], 'employerCost' | 'warnings'>;
  };
}

export interface PayVoucher {
  id: string;
  code: string;
  /** `YYYY-MM-DD`. */
  date: string;
  source: 'BANK' | 'CASH';
  amount: number;
  description: string | null;
  /** Đã khớp cho mọi tháng, mọi chi nhánh. */
  matched: number;
}

export interface PayMatch {
  id: string;
  lineId: string;
  voucherId: string;
  amount: number;
  /** `null`: phiếu chi đã bị xóa hoặc hủy, khoản này không tính là đã trả. */
  voucherCode: string | null;
  date: string | null;
}

export interface PaymentLine {
  lineId: string;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  net: number;
  paid: number;
  remaining: number;
  matches: PayMatch[];
}

export interface PaymentSuggestion {
  reason: 'ALL' | 'NAME' | 'AMOUNT';
  items: { lineId: string; amount: number }[];
}
