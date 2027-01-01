import { Injectable } from '@nestjs/common';
import type { CaseListItem } from '../dto/case-list.types';
import type {
  AskCaseDto,
  CaseAnswer,
  CaseAnswerCase,
  CaseAnswerChoice,
} from '../dto/case-question.dto';
import { CASE_STATUS_LABELS } from '../helpers/case-status-label.helper';
import { CaseListQueryService } from './case-list-query.service';
import {
  CaseQuestionMatchService,
  type CaseMatch,
} from './case-question-match.service';

const MAX_CHOICES = 10;

/** Trả lời câu hỏi về phiếu dịch vụ ở mọi trạng thái. Chỉ đọc, theo rule, không gọi AI. */
@Injectable()
export class CaseQuestionService {
  constructor(
    private readonly matcher: CaseQuestionMatchService,
    private readonly cases: CaseListQueryService,
  ) {}

  async ask(
    { question, caseId }: AskCaseDto,
    branchId?: string,
  ): Promise<CaseAnswer> {
    if (caseId) return this.answerCase(caseId, branchId);
    const matches = await this.matcher.match(question, branchId, {
      byName: true,
    });
    if (!matches.length) return { type: 'NOT_FOUND' };
    if (matches.length === 1) return this.answerCase(matches[0].id, branchId);
    return {
      type: 'CHOICES',
      total: matches.length,
      choices: matches.slice(0, MAX_CHOICES).map(toChoice),
    };
  }

  /** Đọc qua truy vấn danh sách để số tiền bằng số trên bảng và phiếu ngoài chi nhánh không lộ ra. */
  private async answerCase(
    caseId: string,
    branchId?: string,
  ): Promise<CaseAnswer> {
    const { items } = await this.cases.findPage({
      branchId,
      customerScope: { caseId },
      pageSize: 1,
    });
    return items.length
      ? { type: 'CASE', case: toAnswerCase(items[0]) }
      : { type: 'NOT_FOUND' };
  }
}

const VN_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
});
/** Ngày theo giờ Việt Nam: mốc sau 17:00 UTC đã sang ngày hôm sau. */
const vnDay = (at: string | Date | null) =>
  at ? VN_DAY.format(new Date(at)) : null;

const toChoice = (m: CaseMatch): CaseAnswerChoice => ({
  caseId: m.id,
  caseCode: m.code,
  status: m.status,
  statusName: CASE_STATUS_LABELS[m.status],
  licensePlate: m.plate,
  customerName: m.customer,
  day: m.day,
  matchedBy: m.matchedBy,
  voucherCodes: m.voucherCodes,
});

const toAnswerCase = (item: CaseListItem): CaseAnswerCase => ({
  caseId: item.id,
  caseCode: item.caseCode,
  status: item.status,
  statusName: CASE_STATUS_LABELS[item.status],
  licensePlate: item.licensePlate,
  vehicleName:
    [item.vehicleBrandName, item.vehicleModelName].filter(Boolean).join(' ') ||
    null,
  customerName: item.customerName,
  insurerName: item.insurerReceivableAmount ? item.payerName : null,
  receivedAt: vnDay(item.receivedAt ?? item.issuedAt),
  completedAt: vnDay(item.completedAt),
  totalAmount: item.totalAmountWithTax,
  customerAmount: item.customerReceivableAmount,
  insurerAmount: item.insurerReceivableAmount,
  paidAmount: item.paidAmount ?? 0,
  outstandingAmount: item.outstandingAmount,
});
