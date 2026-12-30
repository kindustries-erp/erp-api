import { parseQuestionTerms } from '@/common/utils/question-terms.util';
import {
  CASE_QUESTION_WORDS,
  caseCodeTokens,
  pickByCode,
  questionAmounts,
} from './case-question.rules';

const rows = [
  'GR-PDV2611-0008',
  'GR-PDV2611-0008-Copy1',
  'GN-PDV2611-0008',
  'GR-PDV2608-0013',
  'VV-20261202-001',
].map((code) => ({ code }));
const picked = (question: string) =>
  pickByCode(question, rows).map((r) => r.code);

describe('pickByCode', () => {
  it.each([
    ['GR-PDV2611-0008', ['GR-PDV2611-0008']],
    ['gr pdv2611 0008 còn nợ không', ['GR-PDV2611-0008']],
    ['GR-PDV2611-0008-Copy1', ['GR-PDV2611-0008-Copy1']],
    ['2611-0008', ['GR-PDV2611-0008', 'GN-PDV2611-0008']],
    ['26110008', ['GR-PDV2611-0008', 'GN-PDV2611-0008']],
    ['phiếu 2608-0013', ['GR-PDV2608-0013']],
    ['VV-20261202-001', ['VV-20261202-001']],
    ['2611-00081', []],
    ['0008', []],
    ['xin chào', []],
  ])('%s', (question, expected) => {
    expect(picked(question)).toEqual(expected);
  });
});

it('số tiền có phân cách và biển số không bị coi là mã phiếu', () => {
  for (const q of ['12.500.000', '12 500 000', '51K-123.45', '50E95703']) {
    expect(caseCodeTokens(q)).toEqual([]);
  }
});

it('số tiền gồm cả dãy số trần', () => {
  expect(questionAmounts(parseQuestionTerms('12500000'))).toEqual([12_500_000]);
  expect(questionAmounts(parseQuestionTerms('12tr5'))).toEqual([12_500_000]);
});

it('từ hỏi về phiếu dịch vụ không dính vào tên khách', () => {
  const texts = (q: string) => parseQuestionTerms(q, CASE_QUESTION_WORDS).texts;
  expect(texts('xe của khách Trần Văn Thu đang nợ')).toEqual(['Trần Văn Thu']);
  expect(texts('vì sao xe này còn nợ')).toEqual([]);
});
