import {
  groupSubjects,
  matchSubjects,
  type DiagnosisSubject,
} from './question-subject.rules';

const s = (
  id: string,
  code: string,
  plate: string | null,
  customer: string,
  outstanding = 0,
): DiagnosisSubject => ({
  id,
  code,
  plate,
  customer,
  outstanding,
  day: '2026-10-23',
});
const subjects = [
  s('1', 'GR-PDV2610-0044', '50E95703', 'PHẠM VĂN TÂN', 148_700),
  s('2', 'GR-PDV2608-0013', '50E95703', 'PHẠM VĂN TÂN'),
  s('3', 'GR-PDV2611-0008', '70LD00642', 'CÔNG TY TNHH ACTR'),
  s('4', 'GR-PDV2611-0008-Copy1', '70LD00642', 'CÔNG TY TNHH ACTR', 5),
  s('5', 'GR-PDV2611-0035', '51H32322', 'HỒ THỊ THANH DUNG', 10),
  s('6', 'GR-PDV2611-0026', '51G63717', 'HỒ THỊ THANH DUNG', 20),
];
const ids = (q: string) => matchSubjects(q, subjects).map((x) => x.id);

describe('matchSubjects', () => {
  it.each([
    ['Vì sao xe 50E-957.03 còn nợ?', ['1', '2']],
    ['51h 323.22', ['5']],
    ['gr pdv2608 0013', []],
    ['GR-PDV2611-0008-Copy1', []],
    ['sao khách phạm văn tân còn công nợ 148.700', []],
    ['xin chào', []],
    ['', []],
  ])('%s', (question, expected) => {
    expect(ids(question)).toEqual(expected);
  });
});

it('groupSubjects gộp theo xe, nợ nhiều đứng trước', () => {
  const groups = groupSubjects(subjects);
  expect(groups.map((g) => g.licensePlate)).toEqual([
    '50E95703',
    '51G63717',
    '51H32322',
    '70LD00642',
  ]);
  expect(groups[0]).toMatchObject({
    caseCount: 2,
    outstanding: 148_700,
    query: '50E95703',
  });
});
