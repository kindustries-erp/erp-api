import { Injectable } from '@nestjs/common';
import {
  CaseQuestionMatchService,
  type CaseMatch,
} from '@/v2/modules/cases-garage/services/case-question-match.service';
import { CASE_STATUS_LABELS } from '@/v2/modules/cases-garage/helpers/case-status-label.helper';
import type { DebtDiagnosisAnswer } from './dto/debt-diagnosis-response.dto';
import { diagnoseCase } from './helpers/diagnosis.rules';
import {
  groupSubjects,
  subjectGroups,
  type SubjectGroup,
} from './helpers/question-subject.rules';
import { DebtDiagnosisReaderService } from './services/debt-diagnosis-reader.service';

const MAX_CASES = 10;
const MAX_CHOICES = 10;

/**
 * Trả lời "vì sao còn nợ": tìm phiếu theo biển số, số phiếu dịch vụ hoặc số tiền trong câu hỏi rồi chẩn
 * đoán từng phiếu bằng rule.
 */
@Injectable()
export class DebtDiagnosisGarageService {
  constructor(
    private readonly reader: DebtDiagnosisReaderService,
    private readonly matcher: CaseQuestionMatchService,
  ) {}

  async ask(
    { question, caseId }: { question: string; caseId?: string },
    branchId?: string,
  ): Promise<DebtDiagnosisAnswer> {
    if (caseId) {
      const subjects = await this.reader.subjects(branchId);
      const groups = groupSubjects(subjects.filter((s) => s.id === caseId));
      return groups.length
        ? this.diagnose(groups[0], branchId)
        : { type: 'NOT_FOUND' };
    }
    const matches = await this.matcher.match(question, branchId);
    if (!matches.length) return { type: 'NOT_FOUND' };
    const groups = subjectGroups(matches, await this.reader.subjects(branchId));
    if (!groups.length) return noDebt(matches);
    if (groups.length > 1) {
      return {
        type: 'CHOICES',
        total: groups.length,
        choices: groups
          .slice(0, MAX_CHOICES)
          .map(({ caseIds: _caseIds, ...choice }) => choice),
      };
    }
    return this.diagnose(groups[0], branchId);
  }

  private async diagnose(
    group: SubjectGroup,
    branchId?: string,
  ): Promise<DebtDiagnosisAnswer> {
    const shown = group.caseIds.slice(0, MAX_CASES);
    const [inputs, coverage] = await Promise.all([
      this.reader.inputs(shown, branchId),
      this.reader.coverage(branchId),
    ]);
    return {
      type: 'DIAGNOSIS',
      licensePlate: group.licensePlate,
      customerName: group.customerName,
      outstanding: group.outstanding,
      cases: inputs.map(diagnoseCase),
      omittedCases: group.caseIds.length - shown.length,
      coverage,
    };
  }
}

const noDebt = (matches: CaseMatch[]): DebtDiagnosisAnswer => ({
  type: 'NO_DEBT',
  total: matches.length,
  cases: matches.slice(0, MAX_CHOICES).map((m) => ({
    caseId: m.id,
    caseCode: m.code,
    licensePlate: m.plate,
    statusName: CASE_STATUS_LABELS[m.status],
  })),
});
