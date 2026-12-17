import {
  debtRowLabel,
  formatDebtExportDate,
  formatPeriod,
} from './debt-format.helper';
import type { GarageDebtExportRow } from './debt-export.types';

const row = (over: Partial<GarageDebtExportRow>) =>
  ({
    licensePlate: '',
    partnerName: '',
    partnerCode: '',
    ...over,
  }) as GarageDebtExportRow;

describe('debt-format.helper', () => {
  it('ngày hiển thị dd/MM/yyyy, giá trị không hợp lệ thì để trống', () => {
    expect(formatDebtExportDate(new Date(2026, 10, 5))).toBe('05/11/2026');
    expect(formatDebtExportDate(null)).toBe('');
    expect(formatDebtExportDate('abc')).toBe('');
  });

  it('nhãn dòng gồm biển số và đối tượng, cắt khi quá dài', () => {
    expect(debtRowLabel(row({ partnerCode: 'KH1' }))).toBe(
      '(chưa có BKS) - KH1',
    );
    expect(
      debtRowLabel(row({ licensePlate: '51A-1', partnerName: 'A'.repeat(50) })),
    ).toHaveLength(32);
  });

  it('dòng kỳ báo cáo ghi rõ ngày tính số dư', () => {
    expect(formatPeriod({})).toBe('Kỳ: Tất cả');
    expect(formatPeriod({ asOfDate: new Date(2026, 11, 1) })).toContain(
      'tính đến 01/12/2026',
    );
  });
});
