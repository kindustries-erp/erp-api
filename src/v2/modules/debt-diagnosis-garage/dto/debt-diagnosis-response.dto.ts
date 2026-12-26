import type { CaseDiagnosis } from '../helpers/diagnosis.types';
import type { SubjectGroup } from '../helpers/question-subject.rules';

export interface DiagnosisCoverage {
  /** Ngày mới nhất có sao kê ngân hàng (YYYY-MM-DD). */
  bankTo: string | null;
  /** Ngày mới nhất có sổ quỹ tiền mặt. */
  cashTo: string | null;
}

export type DebtDiagnosisAnswer =
  | {
      type: 'DIAGNOSIS';
      licensePlate: string | null;
      customerName: string | null;
      outstanding: number;
      cases: CaseDiagnosis[];
      /** Số phiếu không hiện vì vượt giới hạn mỗi lần hỏi. */
      omittedCases: number;
      coverage: DiagnosisCoverage;
    }
  | {
      type: 'CHOICES';
      choices: Omit<SubjectGroup, 'caseIds'>[];
      total: number;
    }
  | { type: 'NOT_FOUND' };
