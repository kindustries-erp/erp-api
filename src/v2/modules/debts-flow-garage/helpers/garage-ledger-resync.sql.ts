/**
 * SQL dùng chung của các script dựng lại sổ nợ garage (`resync-garage-payable-costs.ts`, bước `ledger`
 * và khôi phục sổ nợ của `fix-garage-commission`). Chỉ SELECT.
 */
import { SUPPLIER_CASE_CONDITIONS } from '../../debts-garage/helpers/garage-debt-sql.helper';

/** Mọi vụ đã có dòng sổ nợ, cộng vụ đã kết thúc từ ngày mốc (có thể cần tạo dòng mới). `$1` mốc, `$2` mã vụ. */
export const LEDGER_TARGET_SQL = `
SELECT c.id::text AS id, c.so_chung_tu AS code, c.account_key AS account
FROM kgara_cases c
WHERE (
    EXISTS (SELECT 1 FROM debts_garage d WHERE d.case_id = c.id AND d.is_deleted = false)
    OR (${SUPPLIER_CASE_CONDITIONS.join(' AND ')} AND c.ngay_hoan_thanh_cong_viec >= $1)
  )
  AND ($2::text IS NULL OR c.so_chung_tu = ANY (string_to_array($2, ',')))
ORDER BY c.so_chung_tu, c.id`;

export const LEDGER_DEBTS_SQL = `
SELECT direction, party_type, party_key, party_code, original_amount, settled_amount, balance_amount,
       status, excluded, TO_CHAR(due_base_date, 'YYYY-MM-DD') AS due_base_date,
       branch_id::text AS branch_id
FROM debts_garage WHERE case_id::text = $1 AND is_deleted = false
ORDER BY direction, party_type, party_key`;

/** Mọi dòng nợ của vụ (kể cả đã xóa mềm) kèm toàn bộ phân bổ, dạng jsonb: đủ để khôi phục nguyên trạng. */
export const LEDGER_RAW_SQL = `
SELECT to_jsonb(d) AS debt,
       (SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.created_at, a.id), '[]'::jsonb)
          FROM debt_allocations_garage a WHERE a.debt_id = d.id) AS allocations
FROM debts_garage d WHERE d.case_id::text = $1 ORDER BY d.id`;
