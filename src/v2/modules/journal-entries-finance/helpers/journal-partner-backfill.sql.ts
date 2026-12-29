/**
 * SQL điền đối tượng cho bút toán đã có từ trước khi có cột `partner_id`.
 * Đặt ở module này vì chỉ `journal-entries-finance` được ghi bảng sổ; script bên ngoài chỉ ghép tham số.
 */

/**
 * Bút toán chưa có đối tượng nhận đối tượng của chứng từ nguồn; nguồn không có đối tượng thì giữ `NULL`.
 * `fromSql` dạng `<bảng> <alias>`, `partnerSql` là biểu thức trả id đối tác theo alias đó.
 */
export const journalPartnerBackfillSql = (
  sourceTypes: string[],
  fromSql: string,
  partnerSql: string,
) => `
  UPDATE journal_entries_finance e
     SET partner_id = src.partner_id
    FROM (SELECT ${fromSql.trim().split(/\s+/)[1]}.id AS source_id, ${partnerSql} AS partner_id
            FROM ${fromSql}) src
   WHERE e.is_deleted = false AND e.partner_id IS NULL
     AND e.source_type IN (${sourceTypes.map((type) => `'${type}'`).join(', ')})
     AND e.source_id = src.source_id
     AND src.partner_id IS NOT NULL`;

/** Dòng 131/331 của mọi bút toán còn hiệu lực ghi đối tượng của bút toán. */
export const STAMP_JOURNAL_PARTNER_LINES_SQL = `
  UPDATE journal_entry_lines_finance l
     SET partner_id = e.partner_id
    FROM journal_entries_finance e, chart_of_accounts_management a
   WHERE e.id = l.entry_id AND a.id = l.account_id
     AND e.is_deleted = false AND e.partner_id IS NOT NULL
     AND l.partner_id IS DISTINCT FROM e.partner_id
     AND (a.account_code LIKE '131%' OR a.account_code LIKE '331%')`;
