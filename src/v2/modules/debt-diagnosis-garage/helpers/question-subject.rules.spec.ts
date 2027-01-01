import type { CaseMatch } from '@/v2/modules/cases-garage/services/case-question-match.service';
import {
  groupSubjects,
  subjectGroups,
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
  s('1', 'GR-PDV2610-0044', '50E95703', 'Khách A', 148_700),
  s('2', 'GR-PDV2608-0013', '50E95703', 'Khách A'),
  s('4', 'GR-PDV2611-0008-Copy1', '70LD00642', 'Công ty B', 5),
  s('5', 'GR-PDV2611-0035', '51H32322', 'Khách C', 10),
  s('6', 'GR-PDV2611-0026', '51G63717', 'Khách C', 20),
];
const match = (id: string, ...matchedBy: CaseMatch['matchedBy']) =>
  ({ id, matchedBy, voucherCodes: [] }) as unknown as CaseMatch;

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

describe('subjectGroups', () => {
  it('hỏi bằng biển số thì gộp mọi phiếu của xe, phiếu còn nợ đứng trước', () => {
    const groups = subjectGroups(
      [match('2', 'PLATE'), match('1', 'PLATE')],
      subjects,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].caseIds).toEqual(['1', '2']);
    expect(groups[0].match).toBeUndefined();
  });

  it('hỏi bằng mã hoặc số tiền thì mỗi phiếu một lựa chọn, kể cả cùng xe', () => {
    const groups = subjectGroups(
      [match('1', 'TOTAL', 'RECEIPT'), match('2', 'CUSTOMER')],
      subjects,
    );
    expect(groups.map((g) => [g.caseIds, g.query])).toEqual([
      [['1'], 'GR-PDV2610-0044'],
      [['2'], 'GR-PDV2608-0013'],
    ]);
    expect(groups[0].match).toMatchObject({
      caseId: '1',
      matchedBy: ['TOTAL', 'RECEIPT'],
    });
  });

  it('bỏ phiếu chưa có khoản phải thu', () => {
    expect(subjectGroups([match('9', 'CODE')], subjects)).toEqual([]);
  });
});
