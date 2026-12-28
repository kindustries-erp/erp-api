import { ConflictException } from '@nestjs/common';
import { isDocumentNoConflict, saveWithTypedNo } from './document-no-conflict';

const unique = (constraint: string) =>
  Object.assign(new Error('duplicate key'), {
    driverError: { code: '23505', constraint },
  });

describe('document-no-conflict', () => {
  it('chỉ nhận lỗi trùng của cột số phiếu', () => {
    expect(
      isDocumentNoConflict(
        unique('UQ_garage_goods_receipts_receipt_no'),
        'receipt_no',
      ),
    ).toBe(true);
    expect(isDocumentNoConflict(unique('ux_other_source'), 'receipt_no')).toBe(
      false,
    );
    expect(
      isDocumentNoConflict(
        { driverError: { code: '23503', constraint: 'fk_receipt_no' } },
        'receipt_no',
      ),
    ).toBe(false);
    expect(isDocumentNoConflict(new Error('x'), 'receipt_no')).toBe(false);
  });

  it('trùng số gõ tay: trả 409 có ghi số phiếu', async () => {
    const run = saveWithTypedNo('voucher_no', 'GSR-1', () =>
      Promise.reject(unique('ux_garage_stock_receipts_voucher_no')),
    );
    await expect(run).rejects.toBeInstanceOf(ConflictException);
    await expect(run).rejects.toThrow('GSR-1');
  });

  it('lỗi khác giữ nguyên, lưu được thì trả kết quả', async () => {
    const other = unique('ux_garage_stock_issues_source');
    await expect(
      saveWithTypedNo('voucher_no', 'GSI-1', () => Promise.reject(other)),
    ).rejects.toBe(other);
    await expect(
      saveWithTypedNo('voucher_no', 'GSI-1', () => Promise.resolve(1)),
    ).resolves.toBe(1);
  });
});
