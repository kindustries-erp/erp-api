import { documentPeriod } from './reconciliation-period.helper';

describe('documentPeriod', () => {
  it('lấy từ 01/10 năm trước tới hết năm của kỳ', () => {
    expect(documentPeriod({ from: '2026-08-01', to: '2026-08-31' })).toEqual({
      from: '2025-10-01',
      to: '2026-12-31',
    });
  });

  it('kỳ vắt qua hai năm thì tới hết năm sau', () => {
    expect(documentPeriod({ from: '2026-12-01', to: '2027-01-31' })).toEqual({
      from: '2025-10-01',
      to: '2027-12-31',
    });
  });
});
