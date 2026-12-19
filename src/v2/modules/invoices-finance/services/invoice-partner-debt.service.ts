import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { vnDateSql } from '@/v2/core/platform/base/helpers/vn-time.util';

import type {
  InvoicePartnerDebtResponseDto,
  QueryInvoicePartnerDebtDto,
} from '../dto/invoice-partner-debt.dto';
import { buildPartnerDebt } from '../helpers/invoice-partner-debt.helper';

/** $1 chiều, $2 MST. Cùng phạm vi với danh sách hóa đơn cùng đối tác. */
const SCOPE = `e.is_deleted = false AND e.direction = $1
   AND (e.seller_tax_code = $2 OR e.buyer_tax_code = $2)`;

const INVOICES_SQL = `
SELECT e.id, TO_CHAR(e.invoice_date, 'YYYY-MM-DD') AS date,
       COALESCE(e.total_amount, 0) AS total, e.tax_invoice_status AS status,
       (SELECT COALESCE(SUM(a.offset_amount), 0) FROM finance_invoice_adjustments a
         WHERE a.original_invoice_id = e.id) AS offset_original,
       (SELECT COALESCE(SUM(a.offset_amount), 0) FROM finance_invoice_adjustments a
         WHERE a.adjusting_invoice_id = e.id) AS offset_adjusting
  FROM finance_invoices e
 WHERE ${SCOPE}`;

/** Chỉ bút toán cấn trừ còn hiệu lực, cùng điều kiện với `invoice-netoff.helper`. */
const CASH_SQL = `
SELECT e.id AS invoice_id,
       LEFT(COALESCE(TO_CHAR(v.trans_date, 'YYYY-MM-DD'), ${vnDateSql('f.created_at')}), 7) AS month,
       SUM(f.amount) AS amount
  FROM finance_netoff_allocations f
  JOIN finance_invoices e ON e.id = f.target_id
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
  ): Promise<InvoicePartnerDebtResponseDto> {
    const params = [query.direction, query.partner_tax_code.trim()];
    const [invoices, cash, [{ today }]] = await Promise.all([
      this.dataSource.query<Record<string, string | null>[]>(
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
        offsetAsOriginal: Number(row.offset_original),
        offsetAsAdjusting: Number(row.offset_adjusting),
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
