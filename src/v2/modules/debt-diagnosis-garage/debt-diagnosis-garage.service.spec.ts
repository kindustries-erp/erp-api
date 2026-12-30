import type { CaseQuestionMatchService } from '@/v2/modules/cases-garage/services/case-question-match.service';
import { DebtDiagnosisGarageService } from './debt-diagnosis-garage.service';
import type { DebtDiagnosisReaderService } from './services/debt-diagnosis-reader.service';

const subject = (id: string, plate: string) => ({
  id,
  code: `GR-${id}`,
  plate,
  customer: 'PHẠM VĂN TÂN',
  outstanding: 100,
  day: null,
});

describe('DebtDiagnosisGarageService', () => {
  const reader = {
    subjects: jest.fn(),
    inputs: jest.fn(),
    coverage: jest.fn(),
  };
  const matcher = { match: jest.fn() };
  const service = new DebtDiagnosisGarageService(
    reader as unknown as DebtDiagnosisReaderService,
    matcher as unknown as CaseQuestionMatchService,
  );
  const matched = (ids: string[], by: string) =>
    matcher.match.mockResolvedValue(
      ids.map((id) => ({
        id,
        code: `GR-${id}`,
        plate: '50E95703',
        status: 'QUOTED',
        matchedBy: [by],
        voucherCodes: [],
      })),
    );

  beforeEach(() => {
    jest.resetAllMocks();
    reader.inputs.mockResolvedValue([]);
    reader.coverage.mockResolvedValue({ bankTo: '2026-12-17', cashTo: null });
  });

  it('nhận ra biển số, giới hạn 10 phiếu', async () => {
    reader.subjects.mockResolvedValue(
      Array.from({ length: 12 }, (_, i) => subject(`${i}`, '50E95703')),
    );
    matched(
      Array.from({ length: 12 }, (_, i) => `${i}`),
      'PLATE',
    );
    const answer = await service.ask({ question: 'xe 50E95703' }, 'b1');
    expect(answer).toMatchObject({ type: 'DIAGNOSIS', omittedCases: 2 });
    expect(matcher.match).toHaveBeenCalledWith('xe 50E95703', 'b1');
    expect(reader.subjects).toHaveBeenCalledWith('b1');
    expect((reader.inputs.mock.calls[0] as unknown[][])[0]).toHaveLength(10);
  });

  it('hai biển số trong một câu thì cho chọn, không lộ id phiếu', async () => {
    reader.subjects.mockResolvedValue([
      subject('1', '50E95703'),
      subject('2', '51H32322'),
    ]);
    matched(['1', '2'], 'PLATE');
    const answer = await service.ask({ question: '50E95703 và 51H32322' });
    expect(answer).toMatchObject({ type: 'CHOICES', total: 2 });
    expect(JSON.stringify(answer)).not.toContain('caseIds');
  });

  it('một phiếu khớp mã thì chỉ chẩn đoán phiếu đó, không kéo phiếu khác cùng xe', async () => {
    reader.subjects.mockResolvedValue([
      subject('1', '50E95703'),
      subject('2', '50E95703'),
    ]);
    matched(['2'], 'CODE');
    const answer = await service.ask({ question: 'GR-2' });
    expect(answer.type).toBe('DIAGNOSIS');
    expect(reader.inputs).toHaveBeenCalledWith(['2'], undefined);
  });

  it('số tiền trùng nhiều phiếu thì cho chọn, ghi rõ khớp ở khoản nào', async () => {
    reader.subjects.mockResolvedValue([
      subject('1', '50E95703'),
      subject('2', '50E95703'),
    ]);
    matched(['1', '2'], 'TOTAL');
    expect(await service.ask({ question: '100' })).toMatchObject({
      type: 'CHOICES',
      total: 2,
      choices: [
        { match: { caseId: '1', caseCode: 'GR-1', matchedBy: ['TOTAL'] } },
        { match: { caseId: '2' } },
      ],
    });
  });

  it('có phiếu nhưng chưa có khoản phải thu thì NO_DEBT kèm trạng thái', async () => {
    reader.subjects.mockResolvedValue([]);
    matched(['7'], 'CODE');
    expect(await service.ask({ question: 'GR-7' })).toEqual({
      type: 'NO_DEBT',
      total: 1,
      cases: [
        {
          caseId: '7',
          caseCode: 'GR-7',
          licensePlate: '50E95703',
          statusName: 'Báo giá',
        },
      ],
    });
  });

  it('không có phiếu nào thì NOT_FOUND, không đọc công nợ', async () => {
    matched([], 'CODE');
    expect((await service.ask({ question: 'xin chào' })).type).toBe(
      'NOT_FOUND',
    );
    expect(reader.subjects).not.toHaveBeenCalled();
  });

  it('chọn theo id phiếu thì bỏ qua câu hỏi; phiếu ngoài công nợ là NOT_FOUND', async () => {
    reader.subjects.mockResolvedValue([subject('1', '50E95703')]);
    const picked = await service.ask({ question: 'GR-1', caseId: '1' });
    expect(picked.type).toBe('DIAGNOSIS');
    const outside = await service.ask({ question: 'GR-9', caseId: '9' });
    expect(outside.type).toBe('NOT_FOUND');
    expect(matcher.match).not.toHaveBeenCalled();
  });
});
