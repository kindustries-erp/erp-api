import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  JournalSourceType,
  PostingSettlement,
  PostingSource,
  PostingSourcePort,
  PostingSyncRange,
} from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import {
  invoiceRefOf,
  toCashflowSource,
  type CashflowSourceRow,
} from '../helpers/posting-source.mapper';
import { activePartnerSql } from '../helpers/posting-partner.sql';

/**
 * Tài khoản tiền lấy từ ngân hàng hoặc sổ quỹ (đưa về TK gốc nếu danh mục cũ trỏ TK con), thiếu thì `1121` / `1111`.
 * Chi nhánh và cờ hóa đơn của vế tiền theo danh mục: Sổ quản trị là 0, còn lại 1.
 */
const selectSql = (where: string) => `
  SELECT v.id, v.source_type, v.voucher_type, v.voucher_code,
         to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
         to_char(v.transacted_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS document_date,
         v.amount, v.note, v.description, v.reference_number,
         v.correspondent_name, v.partner_name,
         ${activePartnerSql('v.partner_id')} AS partner_id,
         v.cashflow_classification AS classification, v.cashflow_purpose AS purpose,
         v.branch_ids, v.branch_id, v.has_invoice, v.invoice_status,
         coalesce(m.base_account_id, m.id, f.id) AS money_account_id,
         coalesce(ba.branch_id, cb.branch_id) AS money_branch_id,
         CASE WHEN coalesce(ba.book_type, cb.book_type) = 'MANAGEMENT' THEN 0
              WHEN coalesce(ba.id, cb.id) IS NOT NULL THEN 1 END AS money_invoice_flag
    FROM cashflow_vouchers_management v
    LEFT JOIN finance_bank_accounts ba ON ba.id = v.bank_account_id
    LEFT JOIN finance_cash_books cb ON cb.id = v.cash_book_id
    LEFT JOIN chart_of_accounts_management m
      ON m.id = coalesce(ba.accounting_account_id, cb.accounting_account_id)
     AND m.is_deleted = false
    LEFT JOIN chart_of_accounts_management f
      ON f.account_code = CASE WHEN v.source_type = 'CASH' THEN '1111' ELSE '1121' END
     AND f.is_deleted = false
   WHERE v.is_deleted = false
     AND v.status IN ('PAID', 'APPROVED')
     AND v.amount > 0
     ${where}
`;

const SETTLEMENTS_SQL = `
  SELECT n.source_id AS voucher_id, i.direction, i.invoice_no, i.serial_no,
         n.net_off_amount
    FROM (SELECT a.source_id, a.target_id AS invoice_id, sum(a.amount) AS net_off_amount,
                 min(a.created_at) AS created_at, min(a.id::text) AS first_id
            FROM finance_netoff_allocations a
           WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
             AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
             AND a.source_id = ANY($1::uuid[])
           GROUP BY a.source_id, a.target_id) n
    JOIN finance_invoices i ON i.id = n.invoice_id AND i.is_deleted = false
   ORDER BY n.created_at, n.first_id
`;

interface SettlementRow {
  voucher_id: string;
  direction: string;
  invoice_no: string;
  serial_no: string | null;
  net_off_amount: string | number;
}

/**
 * Nguồn hạch toán: dòng tiền V2 (sao kê, sổ quỹ) kèm số đã cấn hóa đơn, chỉ đọc.
 * Số cấn đọc từ sổ cấn trừ V2 (`finance_netoff_allocations`), mỗi cặp dòng tiền ↔ hóa đơn một dòng.
 */
@Injectable()
export class CashflowPostingSourceAdapter implements PostingSourcePort {
  readonly scope = 'CASHFLOW' as const;

  constructor(private readonly rules: PostingRuleReaderService) {}

  async find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]> {
    const rows: CashflowSourceRow[] = await manager.query(
      `${selectSql(
        `AND v.trans_date BETWEEN $1 AND $2
         AND ($3::uuid[] IS NULL OR v.id = ANY($3::uuid[]))`,
      )} ORDER BY v.trans_date, v.id LIMIT $4`,
      [
        range.dateFrom,
        range.dateTo,
        range.ids?.length ? range.ids : null,
        limit,
      ],
    );
    return this.withSettlements(manager, rows);
  }

  async load(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingSource | null> {
    if (sourceType !== 'BANK' && sourceType !== 'CASH') return null;
    const rows: CashflowSourceRow[] = await manager.query(
      selectSql('AND v.id = $1'),
      [sourceId],
    );
    const [source] = await this.withSettlements(manager, rows);
    return source ?? null;
  }

  private async withSettlements(
    manager: EntityManager,
    rows: CashflowSourceRow[],
  ): Promise<PostingSource[]> {
    if (!rows.length) return [];
    const netted: SettlementRow[] = await manager.query(SETTLEMENTS_SQL, [
      rows.map((r) => r.id),
    ]);
    const byVoucher = new Map<string, PostingSettlement[]>();
    const { receivableId, payableId, bookTransferId } =
      await this.rules.defaults(manager);
    for (const item of netted) {
      const list = byVoucher.get(item.voucher_id) ?? [];
      list.push({
        accountId: item.direction === 'IN' ? payableId : receivableId,
        amount: Number(item.net_off_amount) || 0,
        description: `Cấn trừ hóa đơn ${invoiceRefOf(item)}`,
      });
      byVoucher.set(item.voucher_id, list);
    }

    return rows.map((row) => ({
      ...toCashflowSource(row, byVoucher.get(row.id) ?? []),
      bookTransferAccountId: bookTransferId ?? null,
    }));
  }
}
