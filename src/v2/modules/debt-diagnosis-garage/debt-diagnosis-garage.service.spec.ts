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
  const service = new DebtDiagnosisGarageService(
    reader as unknown as DebtDiagnosisReaderService,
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
    const answer = await service.ask('xe 50E95703', 'b1');
    expect(answer).toMatchObject({ type: 'DIAGNOSIS', omittedCases: 2 });
    expect(reader.subjects).toHaveBeenCalledWith('b1');
    expect((reader.inputs.mock.calls[0] as unknown[][])[0]).toHaveLength(10);
  });

  it('hai biển số trong một câu thì cho chọn, không lộ id phiếu', async () => {
    reader.subjects.mockResolvedValue([
      subject('1', '50E95703'),
      subject('2', '51H32322'),
    ]);
    const answer = await service.ask('50E95703 và 51H32322');
    expect(answer).toMatchObject({ type: 'CHOICES', total: 2 });
    expect(JSON.stringify(answer)).not.toContain('caseIds');
  });

  it('tên khách hoặc mã phiếu thì NOT_FOUND', async () => {
    reader.subjects.mockResolvedValue([subject('1', '50E95703')]);
    expect((await service.ask('Phạm Văn Tân')).type).toBe('NOT_FOUND');
    expect((await service.ask('GR-1')).type).toBe('NOT_FOUND');
  });
});
