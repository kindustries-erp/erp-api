import type { DataSource } from 'typeorm';
import { FinancialStatementsService } from './financial-statements.service';

describe('FinancialStatementsService', () => {
  const query = jest.fn();
  const service = new FinancialStatementsService({
    query,
  } as unknown as DataSource);
  beforeEach(() => query.mockReset());

  it('B02 năm: truyền đầu/cuối năm, trạng thái, cờ sổ; trả form theo chế độ', async () => {
    query.mockResolvedValue([
      { code: '5111021', month: 12, debit: 0, credit: 100 },
    ]);
    const report = await service.b02(
      { branchId: null, book: 'MANAGEMENT', includePending: true },
      2026,
      'TT133',
    );
    expect(query.mock.calls[0][1]).toEqual([
      '2026-01-01',
      '2026-12-31',
      null,
      ['POSTED', 'PENDING'],
      0,
    ]);
    expect(report.form).toBe('B02-DNN');
    expect(report.rows.find((r) => r.code === '01')!.total).toBe(100);
    expect(report.notes[0]).toBe('SOURCE_WITH_PENDING');
  });

  it('B01 và cân đối phát sinh: sổ tài chính = cờ 1, chỉ bút toán đã ghi sổ', async () => {
    query.mockResolvedValue([]);
    const scope = {
      branchId: 'br-1',
      book: 'FINANCIAL' as const,
      includePending: false,
    };
    const b01 = await service.b01(scope, 2026, 'TT200');
    expect(b01.form).toBe('B01-DN');
    expect(query.mock.calls[0][1]).toEqual([
      '2026-01-01',
      '2026-12-31',
      'br-1',
      ['POSTED'],
      1,
    ]);
    const tb = await service.trialBalance(scope, '2026-12-01', '2026-12-31');
    expect(tb.balanced).toBe(true);
    expect(tb.notes).toContain('UNASSIGNED_BRANCH_EXCLUDED');
  });
});
