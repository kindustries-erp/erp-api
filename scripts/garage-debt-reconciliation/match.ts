type Row = Record<string, any>;

const near = (a: number, b: number) => Math.abs(a - b) <= 1;

/** Che số tài khoản, số thẻ trong nội dung chuyển khoản: giữ 4 số cuối. */
export const mask = (s: string | null) =>
  (s ?? '').replace(/\s+/g, ' ').replace(/\d{8,}/g, (d) => `…${d.slice(-4)}`);

export const statementText = (v: Row) =>
  mask([v.sender, v.description].filter(Boolean).join(' | '));

/** Nội dung phiếu thu chi: loại, người trả hoặc nhận, ghi chú. */
export const voucherText = (v: Row) =>
  mask([v.content, v.partner, v.note].filter(Boolean).join(' | '));

/**
 * Cặp hóa đơn và phiếu thu của cùng phiếu dịch vụ: theo cấn trừ (V2 hoặc V1) giữa hóa đơn và dòng sao kê
 * của phiếu thu; hóa đơn và phiếu thu chưa có cặp nào thì ghép theo đúng số tiền.
 */
export function pairInvoices(invoices: Row[], receipts: Row[]) {
  const pairs: { invoice: Row; receipt: Row }[] = [];
  for (const invoice of invoices) {
    for (const receipt of receipts) {
      if (receipt.lineId && invoice.nettedLines?.includes(receipt.lineId)) {
        pairs.push({ invoice, receipt });
      }
    }
  }
  for (const invoice of invoices) {
    if (pairs.some((p) => p.invoice === invoice)) continue;
    const receipt = receipts.find(
      (r) =>
        near(r.amount, invoice.amount ?? 0) &&
        !pairs.some((p) => p.receipt === r),
    );
    if (receipt) pairs.push({ invoice, receipt });
  }
  return {
    receiptsOf: (invoice: Row) =>
      pairs.filter((p) => p.invoice === invoice).map((p) => p.receipt),
    invoicesOf: (receipt: Row) =>
      pairs.filter((p) => p.receipt === receipt).map((p) => p.invoice),
  };
}

/** Nhiều chứng từ trong một ô: mỗi chứng từ một dòng. */
export const lines = (rows: Row[], pick: (r: Row) => string | null) =>
  rows.map(pick).filter(Boolean).join('\n');

/** Tổng tiền các chứng từ ghép; không có thì để trống, không ghi 0. */
export const total = (rows: Row[], pick: (r: Row) => number | null) =>
  rows.length ? rows.reduce((t, r) => t + (pick(r) ?? 0), 0) : null;
