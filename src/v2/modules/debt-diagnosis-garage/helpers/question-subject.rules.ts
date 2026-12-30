import type { CaseMatch } from '@/v2/modules/cases-garage/services/case-question-match.service';
import { compact } from './diagnosis-bank-match.rules';

export interface DiagnosisSubject {
  id: string;
  code: string;
  plate: string | null;
  customer: string | null;
  outstanding: number;
  day: string | null;
}

export interface SubjectGroup {
  key: string;
  licensePlate: string | null;
  customerName: string | null;
  caseCount: number;
  outstanding: number;
  /** Câu gửi lại để chọn nhóm này. */
  query: string;
  caseIds: string[];
  /** Có khi hỏi bằng mã phiếu hoặc số tiền: lựa chọn là một phiếu, không phải cả xe. */
  match?: {
    caseId: string;
    caseCode: string;
    matchedBy: CaseMatch['matchedBy'];
    voucherCodes: string[];
  };
}

/** Gộp phiếu theo xe. */
export function groupSubjects(subjects: DiagnosisSubject[]): SubjectGroup[] {
  const groups = new Map<string, SubjectGroup>();
  for (const s of subjects) {
    const key = compact(s.plate) || s.id;
    const group = groups.get(key) ?? {
      key,
      licensePlate: s.plate,
      customerName: s.customer,
      caseCount: 0,
      outstanding: 0,
      query: s.plate || s.code,
      caseIds: [],
    };
    group.caseCount += 1;
    group.outstanding += Number(s.outstanding);
    group.caseIds.push(s.id);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.outstanding - a.outstanding);
}

/**
 * Lựa chọn từ các phiếu khớp câu hỏi. Hỏi bằng biển số thì gộp theo xe; hỏi bằng mã phiếu hoặc số tiền
 * thì mỗi phiếu một lựa chọn, không kéo theo phiếu khác của cùng xe.
 */
export function subjectGroups(
  matches: CaseMatch[],
  subjects: DiagnosisSubject[],
): SubjectGroup[] {
  const byId = new Map(subjects.map((s) => [s.id, s]));
  const found = matches.flatMap((match) => {
    const subject = byId.get(match.id);
    return subject ? [{ match, subject }] : [];
  });
  if (found.every(({ match }) => match.matchedBy.includes('PLATE'))) {
    // Theo thứ tự của danh mục: phiếu còn nợ đứng trước.
    const ids = new Set(found.map(({ subject }) => subject.id));
    return groupSubjects(subjects.filter((s) => ids.has(s.id)));
  }
  return found.map(({ match, subject }) => ({
    key: subject.id,
    licensePlate: subject.plate,
    customerName: subject.customer,
    caseCount: 1,
    outstanding: Number(subject.outstanding),
    query: subject.code,
    caseIds: [subject.id],
    match: {
      caseId: subject.id,
      caseCode: subject.code,
      matchedBy: match.matchedBy,
      voucherCodes: match.voucherCodes,
    },
  }));
}
