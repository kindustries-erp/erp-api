import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import {
  accountsOfRow,
  ITEM_ACCOUNT_COLUMNS,
  type ItemAccountRow,
  itemAccountJoins,
  PostingLineBag,
} from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
  vnDate,
} from './stock-document-posting.base';
import { activePartnerSql } from '../../helpers/posting-partner.sql';

export interface AcceptanceLineRow extends ItemAccountRow {
  acceptance_id: string;
  amount: string | number;
}

const ACCEPTANCE_LINES_SQL = `
  SELECT a.id AS acceptance_id,
         round(a.qty * coalesce(l.unit_price, 0), 2) AS amount,${ITEM_ACCOUNT_COLUMNS}
    FROM proc_order_acceptances_garage a
    JOIN proc_order_lines_garage l ON l.id = a.order_line_id${itemAccountJoins('l.item_code')}
   WHERE a.id = ANY($1::uuid[])
`;

/**
 * Xác nhận đã nhận hàng dùng ngay hoặc nghiệm thu dịch vụ trên đơn mua Garage (không qua kho):
 * Nợ chi phí của mã hàng / Có phải trả người bán. Mã hàng chưa có tài khoản chi phí thì dòng rơi vào
 * tài khoản tạm kèm cảnh báo, kế toán chọn tài khoản rồi mới duyệt được.
 */
export function toAcceptanceSource(
  header: StockDocumentHeaderRow,
  rows: AcceptanceLineRow[],
  payableId: string,
): PostingSource | null {
  const bag = new PostingLineBag();
  for (const row of rows) {
    bag.add('DEBIT', accountsOfRow(row).cogsAccountId, row.amount, 0);
    bag.add('CREDIT', payableId, row.amount, 0);
  }
  return toStockSource(
    'PURCHASE_ACCEPTANCE',
    'IN',
    header,
    bag,
    'Nhận hàng dùng ngay, dịch vụ mua ngoài',
  );
}

/** Nguồn là từng lần xác nhận còn hiệu lực; hủy xác nhận thì nguồn mất và bút toán chờ duyệt được gỡ. */
@Injectable()
export class ProcurementAcceptancePostingAdapter extends StockDocumentPostingBase {
  readonly sourceType = 'PURCHASE_ACCEPTANCE' as const;
  protected readonly headerSql = `
    SELECT a.id, o.order_no AS document_no, ${vnDate('a.accepted_at')} AS entry_date,
           o.supplier_name AS partner_name, o.branch_id,
           ${activePartnerSql('o.supplier_id')} AS partner_id
      FROM proc_order_acceptances_garage a
      JOIN proc_orders_garage o ON o.id = a.order_id
     WHERE a.is_voided = false AND o.is_deleted = false`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    headers: StockDocumentHeaderRow[],
  ): Promise<(PostingSource | null)[]> {
    const { payableId } = await this.rules.defaults(manager);
    const rows: AcceptanceLineRow[] = await manager.query(
      ACCEPTANCE_LINES_SQL,
      [headers.map((h) => h.id)],
    );
    return headers.map((h) =>
      toAcceptanceSource(
        h,
        rows.filter((r) => r.acceptance_id === h.id),
        payableId,
      ),
    );
  }
}
