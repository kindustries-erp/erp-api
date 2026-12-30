import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import type { CashflowManagementCaller } from '../cashflow-vouchers-management.facade';
import type {
  CashflowManagementDetail,
  CashflowManagementRow,
  LinkedInvoiceRow,
} from '../dto/cashflow-management-response.dto';
import type {
  CashflowAnswer,
  CashflowAnswerChoice,
  CashflowAnswerInvoice,
  CashflowAnswerLine,
} from '../dto/cashflow-question.dto';
import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import { cashflowVerdictOf } from '../helpers/cashflow-answer.rules';
import { toCashflowManagementRow } from '../helpers/cashflow-management.mapper';
import {
  hasQuestionTerms,
  parseCashflowQuestion,
  type CashflowQuestionTerms,
} from '../helpers/cashflow-question.rules';
import { cashflowQuestionConditions } from '../helpers/cashflow-question.sql';
import { CashflowManagementDetailService } from './cashflow-management-detail.service';
import { CashflowManagementQueryService } from './cashflow-management-query.service';
import { CashflowSourceAccessService } from './cashflow-source-access.service';

export const MAX_ANSWER_CHOICES = 10;

type VoucherQuery = SelectQueryBuilder<CashflowVoucherManagement>;

/** Trả lời câu hỏi về dòng tiền: đã gắn hóa đơn, đã cấn bao nhiêu. Chỉ đọc, theo rule, không gọi AI. */
@Injectable()
export class CashflowQuestionService {
  constructor(
    private readonly query: CashflowManagementQueryService,
    private readonly detail: CashflowManagementDetailService,
    private readonly access: CashflowSourceAccessService,
  ) {}

  async ask(
    caller: CashflowManagementCaller,
    question: string,
  ): Promise<CashflowAnswer> {
    const sourceType = await this.access.resolveSourceType(caller.userId);
    const terms = parseCashflowQuestion(question);
    if (!hasQuestionTerms(terms))
      return { type: 'NOT_FOUND', understood: terms };

    const scoped = () =>
      this.query.createScopedQuery({ branchId: caller.branchId, sourceType });
    const { rows, total } = await this.findLines(scoped, terms);
    if (!rows.length) return { type: 'NOT_FOUND', understood: terms };
    if (total === 1) {
      return { type: 'LINE', line: await this.lineOf(caller, rows[0].id) };
    }
    const named = await this.query.withPartnerNames(
      rows.map((row) => toCashflowManagementRow(row)),
    );
    return { type: 'CHOICES', total, choices: named.map(toChoice) };
  }

  /** Mã giao dịch là duy nhất nên khớp mã thì lấy đúng dòng đó, không xét phần còn lại của câu. */
  private async findLines(
    scoped: () => VoucherQuery,
    terms: CashflowQuestionTerms,
  ): Promise<{ rows: CashflowVoucherManagement[]; total: number }> {
    if (terms.codes.length) {
      const rows = await scoped()
        .andWhere('v.voucher_code IN (:...cfqVoucherCodes)', {
          cfqVoucherCodes: terms.codes.map((code) => code.toUpperCase()),
        })
        .take(MAX_ANSWER_CHOICES)
        .getMany();
      if (rows.length) return { rows, total: rows.length };
    }
    const qb = scoped();
    for (const { sql, params } of cashflowQuestionConditions(terms)) {
      qb.andWhere(sql, params);
    }
    const [rows, total] = await qb
      .orderBy('v.transacted_at', 'DESC')
      .addOrderBy('v.id', 'DESC')
      .take(MAX_ANSWER_CHOICES)
      .getManyAndCount();
    return { rows, total };
  }

  private async lineOf(
    caller: CashflowManagementCaller,
    id: string,
  ): Promise<CashflowAnswerLine> {
    const found = await this.detail.findOne(caller.branchId, id);
    const [row] = (await this.query.withNetoff([
      found,
    ])) as CashflowManagementDetail[];
    const unnettedAmount = row.unnettedAmount ?? row.amount;
    return {
      ...toChoice(row),
      accountName: row.accountName,
      description: row.description,
      verdict: cashflowVerdictOf(row),
      nettedAmount: row.amount - unnettedAmount,
      unnettedAmount,
      invoices: mergeInvoices(row.linkedInvoices),
      garageVouchers: row.linkedGarageVouchers.map((g) => ({
        id: g.id,
        voucherCode: g.voucherCode,
        licensePlate: g.licensePlate,
      })),
    };
  }
}

const toChoice = (row: CashflowManagementRow): CashflowAnswerChoice => ({
  id: row.id,
  voucherCode: row.voucherCode,
  referenceNumber: row.referenceNumber || null,
  sourceType: row.sourceType,
  direction: row.creditAmount > 0 ? 'IN' : 'OUT',
  transDate: row.transDate,
  amount: row.amount,
  partnerName:
    row.partnerMasterName || row.partnerName || row.correspondentName || null,
});

/** Một hóa đơn vừa gắn vừa cấn trả về hai dòng khác `kind`: gộp lại, giữ số đã cấn. */
function mergeInvoices(rows: LinkedInvoiceRow[]): CashflowAnswerInvoice[] {
  const byId = new Map<string, CashflowAnswerInvoice>();
  for (const row of rows) {
    const current = byId.get(row.invoiceId);
    byId.set(row.invoiceId, {
      invoiceId: row.invoiceId,
      invoiceNo: row.invoiceNo,
      serialNo: row.serialNo,
      nettedAmount: (current?.nettedAmount ?? 0) + (row.netOffAmount ?? 0),
    });
  }
  return [...byId.values()];
}
