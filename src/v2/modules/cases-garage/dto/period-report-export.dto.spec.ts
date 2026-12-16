import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ExportPeriodReportDto } from './period-report-export.dto';

const errors = (raw: object) =>
  validateSync(plainToInstance(ExportPeriodReportDto, raw)).map(
    (e) => e.property,
  );

describe('ExportPeriodReportDto', () => {
  it('hợp lệ: rỗng, hoặc kỳ và mục đúng', () => {
    expect(errors({})).toEqual([]);
    expect(
      errors({
        from: '2026-11-01',
        to: '2026-11-30',
        reportSections: ['overview', 'cashflow'],
      }),
    ).toEqual([]);
  });

  it.each([
    [{ from: '2026-13-01' }, 'from'],
    [{ to: '30/11/2026' }, 'to'],
    [{ reportSections: ['dashboard'] }, 'reportSections'],
    [{ reportSections: ['pnl', 'pnl'] }, 'reportSections'],
    [{ reportSections: 'pnl' }, 'reportSections'],
  ])('từ chối %j', (raw, field) => {
    expect(errors(raw)).toEqual([field]);
  });
});
