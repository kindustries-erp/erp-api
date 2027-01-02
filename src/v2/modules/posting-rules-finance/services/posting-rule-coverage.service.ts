import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NETOFF_BLOCKED_TAX_STATUSES } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import type { PostingDirection, PostingScope } from '@/v2/core/flows/posting';

export interface PostingRuleCoverageItem {
  scope: PostingScope;
  direction: PostingDirection;
  classificationCode: string;
  /** Tên danh mục hóa đơn; dòng tiền để trống, web tự dịch mã. */
  label: string | null;
  documentCount: number;
  /** Quy tắc đang tắt của khóa này: mở để bật lại thay vì tạo mới (tạo mới sẽ trùng). */
  inactiveRuleId: string | null;
}

/**
 * Khóa phân loại chưa có quy tắc đang dùng. Hóa đơn: mọi danh mục còn dùng ở chiều mua (trừ mục đích chỉ
 * dùng khi bán, tức đã có quy tắc bán), cộng danh mục đã gắn trên hóa đơn. Dòng tiền: cặp `phân loại:mục đích` đã có chứng từ.
 * `$1` là trạng thái thuế không còn hiệu lực.
 */
const COVERAGE_SQL = `
  WITH invoice_docs AS (
    SELECT i.direction, i.category_id, count(*)::int AS documents
      FROM finance_invoices i
     WHERE i.is_deleted = false
       AND i.direction IN ('IN', 'OUT')
       AND i.total_amount > 0
       AND coalesce(i.tax_invoice_status, 0) <> ALL($1::int[])
       AND i.category_id IS NOT NULL
     GROUP BY i.direction, i.category_id
  ), keys AS (
    SELECT 'INVOICE' AS scope, d.direction, c.code AS classification_code, c.name AS label,
           coalesce(n.documents, 0) AS documents
      FROM categories_management c
     CROSS JOIN (VALUES ('IN'), ('OUT')) AS d(direction)
      LEFT JOIN invoice_docs n ON n.category_id = c.id AND n.direction = d.direction
     WHERE c.module_key = 'INVOICE'
       AND c.is_deleted = false
       AND (n.documents > 0 OR (d.direction = 'IN' AND c.is_active AND NOT EXISTS (
             SELECT 1 FROM posting_rules_finance s
              WHERE s.scope = 'INVOICE' AND s.direction = 'OUT'
                AND s.classification_code = c.code AND s.is_deleted = false)))
    UNION ALL
    SELECT 'CASHFLOW', CASE WHEN v.voucher_type = 'RECEIPT' THEN 'IN' ELSE 'OUT' END,
           v.cashflow_classification || ':' || v.cashflow_purpose, NULL, count(*)::int
      FROM cashflow_vouchers_management v
     WHERE v.is_deleted = false
       AND v.status IN ('PAID', 'APPROVED')
       AND v.amount > 0
       AND v.cashflow_classification IS NOT NULL
       AND v.cashflow_purpose IS NOT NULL
     GROUP BY 2, 3
  )
  SELECT k.scope, k.direction, k.classification_code AS "classificationCode", k.label,
         k.documents AS "documentCount", r.id AS "inactiveRuleId"
    FROM keys k
    LEFT JOIN posting_rules_finance r
      ON r.scope = k.scope AND r.direction = k.direction
     AND r.classification_code = k.classification_code AND r.is_deleted = false
   WHERE r.id IS NULL OR r.is_active = false
   ORDER BY k.documents DESC, k.scope, k.direction, k.classification_code
`;

/** Danh sách phân loại còn thiếu cấu hình, cho trang quy tắc hạch toán. */
@Injectable()
export class PostingRuleCoverageService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  findMissing(): Promise<PostingRuleCoverageItem[]> {
    return this.dataSource.query(COVERAGE_SQL, [NETOFF_BLOCKED_TAX_STATUSES]);
  }
}
