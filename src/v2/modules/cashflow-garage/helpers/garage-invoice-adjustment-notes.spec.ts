import {
  ADJUSTMENT_NOTE_MARKER,
  INVOICE_ADJUSTMENT_TARGETS,
  buildAdjustmentNote,
  mergeAdjustmentNote,
} from './garage-invoice-adjustment-notes';

const t = INVOICE_ADJUSTMENT_TARGETS[0];

describe('garage-invoice-adjustment-notes', () => {
  it('ghi số giảm, số còn lại và mã phiếu', () => {
    const n = buildAdjustmentNote(t);
    expect(n.startsWith(ADJUSTMENT_NOTE_MARKER)).toBe(true);
    expect(n).toContain('GR-PDV2607-0067');
    expect(n).toContain((1300000).toLocaleString('vi-VN'));
    expect(n).toContain((210200).toLocaleString('vi-VN'));
  });

  it('còn lại không âm khi HH lớn hơn HĐ', () => {
    expect(
      buildAdjustmentNote({ ...t, invoiceTotal: 100, reduceBy: 500 }),
    ).toContain('còn 0 ');
  });

  it('giữ ghi chú cũ và chạy lại không ghi trùng', () => {
    const once = mergeAdjustmentNote('Ghi chú kế toán', t);
    expect(once.startsWith('Ghi chú kế toán\n')).toBe(true);
    const twice = mergeAdjustmentNote(once, t);
    expect(twice).toBe(once);
  });

  it('mỗi HĐ một lần và số giảm nhỏ hơn tổng HĐ', () => {
    const keys = INVOICE_ADJUSTMENT_TARGETS.map((x) => x.invoiceNo);
    expect(new Set(keys).size).toBe(keys.length);
    expect(
      INVOICE_ADJUSTMENT_TARGETS.every((x) => x.reduceBy < x.invoiceTotal),
    ).toBe(true);
  });
});
