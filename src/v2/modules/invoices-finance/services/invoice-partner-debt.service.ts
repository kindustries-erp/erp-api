import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ACTIVE_ADJUSTMENT_LINKS_SQL,
  INVOICE_DEBT_AGG_SQL,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';
import { vnDateSql } from '@/v2/core/platform/base/helpers/vn-time.util';

import type {
  InvoicePartnerDebtResponseDto,
  QueryInvoicePartnerDebtDto,
} from '../dto/invoice-partner-debt.dto';
import { buildPartnerDebt } from '../helpers/invoice-partner-debt.helper';

/** $1 chiều, $2 MST, $3 chi nhánh đang khóa (null là toàn công ty). Cùng phạm vi với danh sách hóa đơn cùng đối tác. */
const SCOPE = `e.is_deleted = false AND e.direction = $1
   AND (e.seller_tax_code = $2 OR e.buyer_tax_code = $2)
   AND ($3::uuid IS NULL OR $3::uuid = ANY(e.branch_ids))`;

const INVOICES_SQL = `
SELECT e.id, TO_CHAR(e.invoice_date, 'YYYY-MM-DD') AS date,
       COALESCE(e.total_amount, 0) AS total, e.tax_invoice_status AS status,
       COALESCE(d.adjustment_amount, 0) AS adjustment, COALESCE(d.linked_count, 0) > 0 AS linked
  FROM finance_invoices e
  LEFT JOIN ${INVOICE_DEBT_AGG_SQL} d ON d.invoice_id = e.id
 WHERE ${SCOPE}`;

/**
 * Chỉ bút toán cấn trừ còn hiệu lực. Tiền nằm trên hóa đơn điều chỉnh đã ghép được tính cho hóa đơn gốc, cùng
 * quy tắc với `INVOICE_DEBT_AGG_SQL`.
 */
const CASH_SQL = `
SELECT e.id AS invoice_id,
       LEFT(COALESCE(TO_CHAR(v.trans_date, 'YYYY-MM-DD'), ${vnDateSql('f.created_at')}), 7) AS month,
       SUM(f.amount) AS amount
  FROM finance_netoff_allocations f
  LEFT JOIN ${ACTIVE_ADJUSTMENT_LINKS_SQL} k ON k.adjusting_invoice_id = f.target_id
  JOIN finance_invoices e ON e.id = COALESCE(k.original_invoice_id, f.target_id)
  LEFT JOIN cashflow_vouchers_management v ON v.id = f.source_id
 WHERE f.source_type = 'CASHFLOW' AND f.target_type = 'INVOICE'
   AND f.reversed_at IS NULL AND f.reversal_of_id IS NULL
   AND ${SCOPE}
 GROUP BY 1, 2`;

/** Ngày hôm nay theo giờ Việt Nam; DB chạy UTC nên `CURRENT_DATE` chậm một ngày trước 7h sáng. */
const TODAY_SQL = `SELECT ${vnDateSql('now()')} AS today`;

/** Phân tích công nợ theo đối tác: tổng, tuổi nợ, biến động theo tháng. Chỉ đọc. */
@Injectable()
export class InvoicePartnerDebtService {
  constructor(private readonly dataSource: DataSource) {}

  async analyze(
    query: QueryInvoicePartnerDebtDto,
    scopeBranchId?: string,
  ): Promise<InvoicePartnerDebtResponseDto> {
    const params = [
      query.direction,
      query.partner_tax_code.trim(),
      scopeBranchId ?? null,
    ];
    const [invoices, cash, [{ today }]] = await Promise.all([
      this.dataSource.query<Record<string, string | boolean | null>[]>(
        INVOICES_SQL,
        params,
      ),
      this.dataSource.query<Record<string, string>[]>(CASH_SQL, params),
      this.dataSource.query<{ today: string }[]>(TODAY_SQL),
    ]);
    return buildPartnerDebt(
      invoices.map((row) => ({
        id: String(row.id),
        date: String(row.date),
        total: Number(row.total),
        status: row.status == null ? null : Number(row.status),
        adjustment: Number(row.adjustment),
        linked: row.linked === true,
      })),
      cash.map((row) => ({
        invoiceId: row.invoice_id,
        month: row.month,
        amount: Number(row.amount),
      })),
      today,
    );
  }
}
