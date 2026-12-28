import { compact } from './diagnosis-bank-match.rules';

export interface DiagnosisSubject {
  id: string;
  code: string;
  plate: string | null;
  customer: string | null;
  outstanding: number;
  day: string | null;
}

/** Biển số ngắn hơn mức này dễ trùng nhầm với số khác trong câu hỏi. */
const MIN_PLATE = 7;

/** Tìm phiếu theo biển số xe có trong câu hỏi. Chat không nhận mã phiếu hay tên khách. */
export function matchSubjects(
  question: string,
  subjects: DiagnosisSubject[],
): DiagnosisSubject[] {
  const tight = compact(question);
  if (!tight) return [];
  return subjects.filter((s) => {
    const plate = compact(s.plate);
    return plate.length >= MIN_PLATE && tight.includes(plate);
  });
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
