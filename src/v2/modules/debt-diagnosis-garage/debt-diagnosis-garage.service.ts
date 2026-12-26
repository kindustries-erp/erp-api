import { Injectable } from '@nestjs/common';
import type { DebtDiagnosisAnswer } from './dto/debt-diagnosis-response.dto';
import { diagnoseCase } from './helpers/diagnosis.rules';
import { groupSubjects, matchSubjects } from './helpers/question-subject.rules';
import { DebtDiagnosisReaderService } from './services/debt-diagnosis-reader.service';

const MAX_CASES = 10;
const MAX_CHOICES = 10;

/** Trả lời "vì sao còn nợ": tìm xe theo biển số trong câu hỏi rồi chẩn đoán từng phiếu bằng rule. */
@Injectable()
export class DebtDiagnosisGarageService {
  constructor(private readonly reader: DebtDiagnosisReaderService) {}

  async ask(question: string, branchId?: string): Promise<DebtDiagnosisAnswer> {
    const subjects = await this.reader.subjects(branchId);
    const groups = groupSubjects(matchSubjects(question, subjects));
    if (!groups.length) return { type: 'NOT_FOUND' };
    if (groups.length > 1) {
      return {
        type: 'CHOICES',
        total: groups.length,
        choices: groups
          .slice(0, MAX_CHOICES)
          .map(({ caseIds: _caseIds, ...choice }) => choice),
      };
    }
    const [group] = groups;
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
