import {
  mergeMarkedNote,
  PLAN_B_BANK_NOTES,
  PLAN_B_INVOICE_LINKS,
  PLAN_B_NOTE_MARKER,
} from './garage-plan-b-links';
import { INVOICE_NETOFF_FIX_TARGETS } from './garage-invoice-netoff-fix.targets';

describe('mergeMarkedNote', () => {
  it('ghi mới khi chưa có ghi chú', () => {
    expect(mergeMarkedNote(null, 'a')).toBe(`${PLAN_B_NOTE_MARKER} a`);
  });

  it('giữ ghi chú cũ, thêm dòng marker', () => {
    expect(mergeMarkedNote('Bảo hiểm', 'a')).toBe(
      `Bảo hiểm\n${PLAN_B_NOTE_MARKER} a`,
    );
  });

  it('chạy lại chỉ thay dòng marker, không ghi trùng', () => {
    const once = mergeMarkedNote('x\n[ĐC-HH] y', 'a');
    expect(mergeMarkedNote(once, 'b')).toBe(
      `x\n[ĐC-HH] y\n${PLAN_B_NOTE_MARKER} b`,
    );
  });
});

describe('danh sách nối Plan B', () => {
  it('mỗi HĐ và sao kê của đợt cấn trừ đều có ghi chú', () => {
    const invoices = new Set(PLAN_B_INVOICE_LINKS.map((l) => l.invoiceNo));
    const banks = new Set(PLAN_B_BANK_NOTES.map((b) => b.bankRef));
    for (const t of INVOICE_NETOFF_FIX_TARGETS) {
      expect(invoices.has(t.invoiceNo)).toBe(true);
      expect(banks.has(t.bankRef)).toBe(true);
    }
  });

  it('không HĐ nào bị nối hai phiếu', () => {
    const keys = PLAN_B_INVOICE_LINKS.map(
      (l) => `${l.serialNo}-${l.invoiceNo}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});
