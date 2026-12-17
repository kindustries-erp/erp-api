import {
  DEDUCTIBLE_1080_MARKER,
  DEDUCTIBLE_BANK_NOTES,
  DEDUCTIBLE_INVOICE_NOTES,
} from './garage-deductible-1080-notes';
import { mergeMarkedNote, PLAN_B_NOTE_MARKER } from './garage-plan-b-links';

describe('ghi chú HĐ khấu trừ 1.080.000', () => {
  it('10 HĐ garage, không trùng, mỗi HĐ có số tiền 1.080.000', () => {
    const keys = DEDUCTIBLE_INVOICE_NOTES.map(
      (n) => `${n.serialNo}-${n.invoiceNo}`,
    );
    expect(keys).toHaveLength(10);
    expect(new Set(keys).size).toBe(10);
    for (const n of DEDUCTIBLE_INVOICE_NOTES)
      expect(n.note).toContain('1.080.000');
  });

  it('1 dòng sao kê trống, không trùng', () => {
    const refs = DEDUCTIBLE_BANK_NOTES.map((b) => b.bankRef);
    expect(new Set(refs).size).toBe(1);
  });

  it('marker riêng không đè dòng [Cấn trừ đợt 2] cũ và chạy lại không ghi trùng', () => {
    const old = mergeMarkedNote(null, 'cũ');
    const once = mergeMarkedNote(old, 'mới', DEDUCTIBLE_1080_MARKER);
    expect(once).toBe(
      `${PLAN_B_NOTE_MARKER} cũ\n${DEDUCTIBLE_1080_MARKER} mới`,
    );
    expect(mergeMarkedNote(once, 'mới', DEDUCTIBLE_1080_MARKER)).toBe(once);
  });

  it('thay dòng marker tại chỗ, không đảo thứ tự khi có hai marker', () => {
    const a = mergeMarkedNote(null, 'a');
    const both = mergeMarkedNote(a, 'b', DEDUCTIBLE_1080_MARKER);
    expect(mergeMarkedNote(both, 'a')).toBe(both);
    expect(mergeMarkedNote(both, 'a2')).toBe(
      `${PLAN_B_NOTE_MARKER} a2\n${DEDUCTIBLE_1080_MARKER} b`,
    );
  });
});
