/**
 * Điều kiện tìm hóa đơn theo từ khóa cho SQL thuần (alias `i`), cùng bộ trường với trang danh sách:
 * số HĐ, ký hiệu, đối tác, MST, diễn giải và số tiền. Từ khóa luôn đi qua tham số.
 */
export interface InvoiceSearchTerms {
  /** Mẫu ILIKE cho cột chữ, null khi không tìm. */
  text: string | null;
  /** Mẫu LIKE cho phần nguyên của số tiền, null khi từ khóa không phải số. */
  amount: string | null;
}

/** Ít hơn số chữ số này thì không so số tiền, tránh trả về gần như mọi hóa đơn. */
export const MIN_AMOUNT_SEARCH_DIGITS = 3;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export function invoiceSearchTerms(search?: string | null): InvoiceSearchTerms {
  const term = search?.trim();
  if (!term) return { text: null, amount: null };
  const digits = /^[\d.,\s]+$/.test(term) ? term.replace(/\D/g, '') : '';
  return {
    text: `%${escapeLike(term)}%`,
    amount: digits.length >= MIN_AMOUNT_SEARCH_DIGITS ? `%${digits}%` : null,
  };
}

/**
 * `text`, `amount` là placeholder (vd. `$7`, `$8`). `extraAmounts` là biểu thức số bổ sung
 * của nơi gọi (vd. số còn phải cấn).
 */
export function invoiceSearchCondition(
  params: { text: string; amount: string },
  extraAmounts: string[] = [],
): string {
  const { text, amount } = params;
  const columns = [
    `concat_ws('-', nullif(i.serial_no, ''), i.invoice_no)`,
    `CASE i.direction WHEN 'OUT' THEN i.buyer_name ELSE i.seller_name END`,
    `CASE i.direction WHEN 'OUT' THEN i.buyer_personal_name END`,
    `CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END`,
    'i.description',
  ];
  const amounts = [
    'i.total_amount',
    'i.pre_vat_amount',
    'i.vat_amount',
    ...extraAmounts,
  ];
  return `(
        ${columns.map((c) => `${c} ILIKE ${text}::text`).join('\n        OR ')}
        OR (${amount}::text IS NOT NULL AND (
          ${amounts.map((a) => `trunc(${a})::bigint::text LIKE ${amount}::text`).join('\n          OR ')}
        ))
      )`;
}
