import { PERIOD_REPORT_SECTION_KEYS } from '../dto/period-report.types';
import { buildPeriodReportFileName } from './period-report.file-name';

const NOW = new Date(2026, 11, 1, 9, 5, 7);

describe('buildPeriodReportFileName', () => {
  it('đủ 6 mục: không ghi nhãn mục, có kỳ', () => {
    expect(
      buildPeriodReportFileName(
        PERIOD_REPORT_SECTION_KEYS,
        '2026-11-01',
        '2026-11-30',
        NOW,
      ),
    ).toMatch(/^Bao_cao_Garage_20261101-20261130_\d{8}_\d{6}\.xlsx$/);
  });

  it('một phần mục: nhãn theo thứ tự chuẩn; thiếu kỳ thì bỏ phần kỳ', () => {
    expect(
      buildPeriodReportFileName(['pnl', 'cashflow'], undefined, undefined, NOW),
    ).toMatch(/^Bao_cao_Garage_Loi_nhuan_Thu_chi_\d{8}_\d{6}\.xlsx$/);
  });

  it('chỉ có đến ngày', () => {
    expect(
      buildPeriodReportFileName(['overdue'], undefined, '2026-11-30', NOW),
    ).toMatch(/^Bao_cao_Garage_No_qua_han_-20261130_/);
  });
});
