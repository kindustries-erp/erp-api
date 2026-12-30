/**
 * Khoản thu chi của một phiếu dịch vụ V1, kèm mã phiếu thu chi, sao kê và hóa đơn mà dòng sao kê đang cấn.
 * Một dòng sao kê có thể trả gộp nhiều xe: hóa đơn của xe khác cùng dùng dòng đó thì bỏ qua; hóa đơn còn lại không
 * thuộc phiếu này trả về với `inCase` = false. $1 id phiếu.
 */
export const CASE_SETTLEMENTS_SQL = `
SELECT s.id::text AS "id",
       s.case_id::text AS "caseId",
       s.bank_transaction_id::text AS "bankTransactionId",
       s.settlement_type::text AS "settlementType",
       s.source_channel::text AS "sourceChannel",
       s.category::text AS "category",
       s.amount::numeric AS "amount",
       s.trans_date AS "transDate",
       s.partner_name::text AS "partnerName",
       s.note::text AS "note",
       s.created_at AS "createdAt",
       s.payer_type::text AS "payerType",
       cv.payment_method::text AS "paymentMethod",
       coalesce(cv.voucher_code, s.receipt_number)::text AS "voucherCode",
       t.reference_number::text AS "referenceNumber",
       t.source_type::text AS "sourceType",
       t.correspondent_name::text AS "correspondentName",
       b.bank_name::text AS "bankName",
       b.account_number::text AS "accountNumber",
       c.name::text AS "cashBookName",
       coalesce(inv.items, '[]'::json) AS "invoices"
  FROM kgara_case_settlements s
  LEFT JOIN kgara_cashflow_vouchers cv ON cv.id = s.cashflow_voucher_id
  LEFT JOIN erp_bank_transactions t ON s.bank_transaction_id = t.id
  LEFT JOIN erp_bank_accounts b ON t.bank_account_id = b.id
  LEFT JOIN erp_cash_books c ON t.cash_book_id = c.id
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object('id', n.invoice_id, 'invoiceNo', i.invoice_no,
             'amount', n.amount, 'inCase', n.in_case) ORDER BY i.invoice_no) AS items
      FROM (
        SELECT o.invoice_id, sum(o.net_off_amount)::float8 AS amount,
               EXISTS (SELECT 1 FROM kgara_case_linked_invoice l
                        WHERE l."invoiceId" = o.invoice_id AND l."caseDbId" = s.case_id) AS in_case
          FROM erp_invoice_voucher_netoff o
         WHERE o.bank_transaction_id = s.bank_transaction_id
         GROUP BY o.invoice_id) n
      JOIN erp_invoices i ON i.id = n.invoice_id
     WHERE n.in_case OR NOT EXISTS (
       SELECT 1 FROM kgara_case_linked_invoice l
         JOIN kgara_case_settlements x ON x.case_id = l."caseDbId"
        WHERE l."invoiceId" = n.invoice_id AND x.bank_transaction_id = s.bank_transaction_id)
  ) inv ON true
 WHERE s.case_id::text = $1
 ORDER BY s.created_at DESC`;
