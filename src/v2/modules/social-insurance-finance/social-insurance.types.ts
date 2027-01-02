/** Một người có đóng bảo hiểm trong tháng, số lấy từ bảng lương. */
export interface Contribution {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  /** Mã số BHXH đã lưu. */
  code: string | null;
  /** Mức đóng sau khi áp trần. */
  base: number;
  employee: number;
  /** Phần công ty, không gồm kinh phí công đoàn vì không nộp cho cơ quan BHXH. */
  employer: number;
  total: number;
}

/** Một dòng trong file C12. */
export interface C12Row {
  code: string | null;
  nationalId: string | null;
  fullName: string;
  base: number;
  amount: number;
}

export type CompareStatus =
  | 'MATCH'
  | 'MISSING'
  | 'EXTRA'
  | 'BASE_DIFF'
  | 'AMOUNT_DIFF';

/** Kết quả so một người: số trên ERP bên trái, số trên C12 bên phải. */
export interface CompareRow {
  /** Khóa ổn định để ghi chú còn giữ được khi nạp lại file. */
  key: string;
  status: CompareStatus | null;
  employeeId: string | null;
  employeeCode: string | null;
  fullName: string;
  code: string | null;
  base: number | null;
  employee: number | null;
  employer: number | null;
  total: number | null;
  c12Base: number | null;
  c12Amount: number | null;
  /** C12 trừ ERP. */
  difference: number | null;
  note: string | null;
}

export type ChangeKind = 'INCREASE' | 'DECREASE' | 'BASE_CHANGE';

/** Tăng, giảm lao động hoặc đổi mức đóng so với tháng trước. */
export interface ChangeRow {
  kind: ChangeKind;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  code: string | null;
  before: number;
  after: number;
}

export interface InsurancePerson {
  employeeId: string;
  code: string | null;
  nationalId: string | null;
}
