import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  escapeSqlLike,
  normalizeSearchKeyword,
} from '@/common/utils/query-builder.util';
import { parseQuestionTerms } from '@/common/utils/question-terms.util';
import type { CaseStatus } from '../entities/case-garage.enums';
import {
  CASE_QUESTION_WORDS,
  caseCodeTokens,
  compactText,
  pickByCode,
  questionAmounts,
} from '../helpers/case-question.rules';
import {
  CASES_BY_AMOUNT_SQL,
  CASES_BY_CODE_SQL,
  CASES_BY_NAME_SQL,
  CASES_BY_PLATE_SQL,
} from '../helpers/case-question.sql';

/** Khoản của phiếu khớp với câu hỏi; `RECEIPT`, `PAYMENT` là phiếu thu, phiếu chi gắn phiếu dịch vụ. */
export type CaseMatchedBy =
  | 'PLATE'
  | 'CODE'
  | 'NAME'
  | 'TOTAL'
  | 'CUSTOMER'
  | 'INSURER'
  | 'OUTSTANDING'
  | 'RECEIPT'
  | 'PAYMENT';

export interface CaseMatch {
  id: string;
  code: string;
  status: CaseStatus;
  plate: string | null;
  customer: string | null;
  /** Ngày xếp kỳ (YYYY-MM-DD, giờ VN). */
  day: string | null;
  matchedBy: CaseMatchedBy[];
  /** Mã phiếu thu chi khớp số tiền. */
  voucherCodes: string[];
}

type RawMatch = Omit<CaseMatch, 'matchedBy' | 'voucherCodes'>;

const tagged = (rows: RawMatch[], by: CaseMatchedBy): CaseMatch[] =>
  rows.map((row) => ({ ...row, matchedBy: [by], voucherCodes: [] }));

/**
 * Tìm phiếu dịch vụ mà câu hỏi nhắc tới: biển số, rồi mã phiếu, rồi số tiền, rồi tên khách; dừng ở mức
 * đầu tiên có kết quả. Dùng chung cho chat Hoạt động garage và chat công nợ garage. Chỉ đọc.
 */
@Injectable()
export class CaseQuestionMatchService {
  constructor(private readonly dataSource: DataSource) {}

  async match(
    question: string,
    branchId?: string,
    opts: { byName?: boolean } = {},
  ): Promise<CaseMatch[]> {
    const find = <T = RawMatch>(sql: string, param: unknown): Promise<T[]> =>
      this.dataSource.query(sql, [branchId ?? null, param]);

    const tight = compactText(question);
    if (!tight) return [];
    const byPlate = await find(CASES_BY_PLATE_SQL, tight);
    if (byPlate.length) return tagged(byPlate, 'PLATE');

    const tokens = caseCodeTokens(question);
    if (tokens.length) {
      const ending = await find(
        CASES_BY_CODE_SQL,
        tokens.map((token) => `%${token}`),
      );
      const byCode = pickByCode(question, ending);
      if (byCode.length) return tagged(byCode, 'CODE');
    }

    const terms = parseQuestionTerms(question, CASE_QUESTION_WORDS);
    const amounts = questionAmounts(terms);
    if (amounts.length) {
      const byAmount = await find<CaseMatch>(CASES_BY_AMOUNT_SQL, amounts);
      if (byAmount.length) return byAmount;
    }
    if (!opts.byName || !terms.texts.length) return [];
    return tagged(
      await find(
        CASES_BY_NAME_SQL,
        terms.texts.map((t) => `%${escapeSqlLike(normalizeSearchKeyword(t))}%`),
      ),
      'NAME',
    );
  }
}
