/** Thông tin hiển thị cho các dòng xuất (`$1` uuid[]): tài khoản NH, sổ quỹ, đối tác, tên mọi chi nhánh. */
export const EXPORT_LOOKUP_SQL = `
  SELECT v.id,
         a.bank_code AS "bankCode", a.account_number AS "accountNumber",
         c.name AS "cashBookName", p.name AS "partnerName",
         COALESCE((SELECT string_agg(b.name, ', ' ORDER BY b.name)
                     FROM branches_management b WHERE b.id = ANY(v.branch_ids)), '') AS "branchNames"
    FROM cashflow_vouchers_management v
    LEFT JOIN finance_bank_accounts a ON a.id = v.bank_account_id
    LEFT JOIN finance_cash_books c ON c.id = v.cash_book_id
    LEFT JOIN business_partners_management p ON p.id = v.partner_id
   WHERE v.id = ANY($1::uuid[])
`;

/** Hóa đơn cấn trừ (sổ V2) của các dòng xuất (`$1` uuid[]), mỗi cặp một dòng, cùng cột với file xuất cũ. */
export const EXPORT_NETOFF_SQL = `
  SELECT n.source_id AS "bankTransactionId",
         n.net_off_amount AS "netOffAmount",
         i.id AS "invoiceId", i.invoice_no AS "invoiceNo", i.serial_no AS "serialNo",
         i.invoice_date AS "invoiceDate", i.description AS "invoiceDescription",
         i.direction, i.seller_name AS "sellerName", i.seller_tax_code AS "sellerTaxCode",
         i.buyer_name AS "buyerName", i.buyer_tax_code AS "buyerTaxCode",
         i.total_amount AS "totalAmount",
         (SELECT string_agg(ib.name, ', ' ORDER BY ib.name)
            FROM branches_management ib WHERE ib.id = ANY(i.branch_ids)) AS "invoiceBranchName"
    FROM (SELECT a.source_id, a.target_id AS invoice_id, sum(a.amount) AS net_off_amount
            FROM finance_netoff_allocations a
           WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
             AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
             AND a.source_id = ANY($1::uuid[])
           GROUP BY a.source_id, a.target_id) n
    JOIN finance_invoices i ON i.id = n.invoice_id
   ORDER BY i.invoice_date ASC
`;

/**
 * Hóa đơn link tra cứu v2 (`cashflow_invoice_links`, không cấn trừ) của các dòng xuất (`$1` uuid[]).
 * Cùng alias cột với `EXPORT_NETOFF_SQL`; `netOffAmount` = 0 vì link không trừ công nợ nên không đổi cột
 * "Số tiền cấn trừ" và "Còn lại" của file. Bỏ link đã xóa mềm.
 */
export const EXPORT_LINKS_SQL = `
  SELECT l.cashflow_voucher_id AS "bankTransactionId",
         0::numeric AS "netOffAmount",
         i.id AS "invoiceId", i.invoice_no AS "invoiceNo", i.serial_no AS "serialNo",
         i.invoice_date AS "invoiceDate", i.description AS "invoiceDescription",
         i.direction, i.seller_name AS "sellerName", i.seller_tax_code AS "sellerTaxCode",
         i.buyer_name AS "buyerName", i.buyer_tax_code AS "buyerTaxCode",
         i.total_amount AS "totalAmount",
         (SELECT string_agg(ib.name, ', ' ORDER BY ib.name)
            FROM branches_management ib WHERE ib.id = ANY(i.branch_ids)) AS "invoiceBranchName"
    FROM cashflow_invoice_links l
    JOIN finance_invoices i ON i.id = l.invoice_id
   WHERE l.cashflow_voucher_id = ANY($1::uuid[]) AND l.is_deleted = false
   ORDER BY i.invoice_date ASC
`;
