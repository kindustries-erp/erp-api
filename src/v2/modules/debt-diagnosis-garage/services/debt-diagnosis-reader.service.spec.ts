import {
  DIAGNOSIS_BANK_LINES_SQL,
  DIAGNOSIS_CASES_SQL,
  DIAGNOSIS_LINE_USAGE_SQL,
  DIAGNOSIS_LINE_VOUCHERS_SQL,
} from '../helpers/diagnosis.sql';
import { DebtDiagnosisReaderService } from './debt-diagnosis-reader.service';

const line = (id: string) => ({ id, date: '2026-12-20', amount: 5 });

describe('DebtDiagnosisReaderService', () => {
  it('receiptCodes gồm phiếu của chính phiếu đang xem và phiếu chưa chia; usedBy chỉ tính phiếu khác', async () => {
    const answers = new Map<string, unknown[]>([
      [DIAGNOSIS_CASES_SQL, [{ id: 'c1', issuedDate: '2026-12-01' }]],
      [DIAGNOSIS_BANK_LINES_SQL, [line('own'), line('other'), line('free')]],
      [
        DIAGNOSIS_LINE_USAGE_SQL,
        [
          { line_id: 'own', case_id: 'c1', case_code: 'PDV-1', amount: 3 },
          { line_id: 'other', case_id: 'c2', case_code: 'PDV-2', amount: 5 },
        ],
      ],
      [
        DIAGNOSIS_LINE_VOUCHERS_SQL,
        [
          { line_id: 'own', code: 'PT-1' },
          { line_id: 'other', code: 'PT-2' },
        ],
      ],
    ]);
    const query = jest.fn((sql: string) =>
      Promise.resolve(answers.get(sql) ?? []),
    );
    const [input] = await new DebtDiagnosisReaderService({
      query,
    } as never).inputs(['c1']);
    expect(input.bankLines).toMatchObject([
      { id: 'own', receiptCodes: ['PT-1'], usedByCaseCodes: [] },
      { id: 'other', receiptCodes: ['PT-2'], usedByCaseCodes: ['PDV-2'] },
      { id: 'free', receiptCodes: [], usedByCaseCodes: [] },
    ]);
  });
});
