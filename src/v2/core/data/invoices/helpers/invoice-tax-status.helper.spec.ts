import { BadRequestException } from '@nestjs/common';
import {
  countedTaxStatusSql,
  isCountedTaxStatus,
  assertNetoffChangeAllowed,
  resolveImportedTaxInvoiceStatus,
} from './invoice-tax-status.helper';

describe('resolveImportedTaxInvoiceStatus', () => {
  it('thay thế → 2, điều chỉnh → 3, còn lại → 1', () => {
    expect(
      resolveImportedTaxInvoiceStatus(null, 'Hóa đơn thay thế cho ...'),
    ).toBe(2);
    expect(resolveImportedTaxInvoiceStatus('REPLACE', null)).toBe(2);
    expect(resolveImportedTaxInvoiceStatus(null, 'Điều chỉnh tăng')).toBe(3);
    expect(resolveImportedTaxInvoiceStatus('ADJUST', undefined)).toBe(3);
    expect(resolveImportedTaxInvoiceStatus(null, null)).toBe(1);
  });
});

describe('assertNetoffChangeAllowed', () => {
  it('chặn thêm hoặc tăng cấn trừ vào HĐ bị thay thế (4) hoặc bị hủy (6)', () => {
    expect(() => assertNetoffChangeAllowed(4, 0, 100)).toThrow(
      BadRequestException,
    );
    expect(() => assertNetoffChangeAllowed(6, 100, 200)).toThrow(/bị hủy/);
    expect(() => assertNetoffChangeAllowed(4, 0, 100, 'C25TGA-134 ')).toThrow(
      /C25TGA-134 đã bị thay thế/,
    );
  });

  it('cho giảm, gỡ, giữ nguyên, và mọi trạng thái còn hiệu lực', () => {
    expect(() => assertNetoffChangeAllowed(4, 100, 50)).not.toThrow();
    expect(() => assertNetoffChangeAllowed(4, 100, 0)).not.toThrow();
    expect(() => assertNetoffChangeAllowed(4, 100, 100)).not.toThrow();
    for (const s of [1, 2, 3, 5, null, undefined])
      expect(() => assertNetoffChangeAllowed(s, 0, 100)).not.toThrow();
  });
});

describe('isCountedTaxStatus', () => {
  it('chỉ loại HĐ bị thay thế (4) và bị hủy (6); SQL cùng quy tắc', () => {
    expect([null, undefined, 1, 2, 3, 5].every(isCountedTaxStatus)).toBe(true);
    expect([4, 6].some(isCountedTaxStatus)).toBe(false);
    expect(countedTaxStatusSql('e.x')).toBe('COALESCE(e.x, 0) NOT IN (4, 6)');
  });
});
