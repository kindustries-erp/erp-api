import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { NETOFF_BLOCKED_TAX_STATUSES } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import type {
  JournalSourceType,
  PostingSource,
  PostingSourcePort,
  PostingSyncRange,
} from '@/v2/core/flows/posting';
import { resolveGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import {
  ITEM_ACCOUNT_COLUMNS,
  itemAccountJoins,
} from '../helpers/stock-ledger-lines.helper';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { parseCaseStockIssueFrom } from '@/v2/modules/inventory-movements-garage-issues/helpers/case-stock-issue.planner';
import {
  ACCRUED_RECEIPTS_SQL,
  type AccruedCaseRow,
  accruedCasesSql,
  type AccruedReceiptRow,
  accruesOn,
  invoiceAccrualFrom,
  MATCHED_RECEIPTS_SQL,
  type MatchedReceiptRow,
} from '../helpers/pending-invoice-accrual';
import {
  type InvoiceAcceptedRow,
  type InvoiceAccrualContext,
  type InvoiceItemRow,
  toInvoiceSource,
  type InvoiceSourceRow,
} from '../helpers/posting-source.mapper';
import {
  activePartnerSql,
  partnerByTaxCodeSql,
  partnerOfGarageCaseSql,
} from '../helpers/posting-partner.sql';
import {
  ASSET_ORDERS_SQL,
  type AssetOrderRow,
  withAssetOrder,
} from '../helpers/asset-order-invoice';
import type { InvoiceOffsetRow } from '../helpers/invoice-offset.mapper';

/** `$1` là trạng thái thuế không còn hiệu lực. Hóa đơn điều chỉnh âm không hạch toán tự động. */
const selectSql = (where: string) => `
  SELECT i.id, i.direction, i.invoice_no, i.serial_no,
         to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date,
         i.description, i.seller_name,
         coalesce(nullif(trim(i.buyer_name), ''), i.buyer_personal_name) AS buyer_name,
         i.total_amount, i.pre_vat_amount, i.vat_amount, i.branch_ids, i.branch_id,
         c.code AS category_code,
         ${partnerByTaxCodeSql(
           "CASE WHEN i.direction = 'IN' THEN i.seller_tax_code ELSE i.buyer_tax_code END",
         )} AS partner_id
    FROM finance_invoices i
    LEFT JOIN categories_management c ON c.id = i.category_id AND c.is_deleted = false
   WHERE i.is_deleted = false
     AND i.direction IN ('IN', 'OUT')
     AND i.total_amount > 0
     AND coalesce(i.tax_invoice_status, 0) <> ALL($1::int[])
     ${where}
`;

/** Dòng hóa đơn đã ghép mã hàng garage kèm tiền trước thuế và tài khoản của mã hàng. */
const ITEMS_SQL = `
  SELECT l.invoice_id, l.id AS link_id, l.item_code, l.qty,
         coalesce(nullif(ii.pre_vat_amount, 0), l.qty * l.unit_cost) AS amount,${ITEM_ACCOUNT_COLUMNS}
    FROM invoice_item_links_garage l
    JOIN finance_invoice_items ii ON ii.id = l.invoice_item_id${itemAccountJoins('l.item_code')}
   WHERE l.invoice_id = ANY($1::uuid[])
     AND l.status IN ('MATCHED', 'SHORT', 'POSTED')
   ORDER BY l.invoice_id, l.id
`;

/**
 * Phần đã xác nhận nhận hàng không qua kho (chưa hủy) của các đơn mua Garage gắn hóa đơn: số tiền và
 * tài khoản chi phí khớp đúng bút toán `PURCHASE_ACCEPTANCE` đã ghi ở sổ không hóa đơn.
 */
const ACCEPTED_SQL = `
  SELECT o.supplier_invoice_id AS invoice_id, o.branch_id,
         round(a.qty * coalesce(l.unit_price, 0), 2) AS amount,${ITEM_ACCOUNT_COLUMNS}
    FROM proc_orders_garage o
    JOIN proc_order_acceptances_garage a ON a.order_id = o.id AND a.is_voided = false
    JOIN proc_order_lines_garage l ON l.id = a.order_line_id${itemAccountJoins('l.item_code')}
   WHERE o.supplier_invoice_id = ANY($1::uuid[]) AND o.is_deleted = false
   ORDER BY o.supplier_invoice_id, a.accepted_at, a.id
`;

/**
 * Dòng hóa đơn thay thế đang bù phiếu nhập không hóa đơn (đã chuyển ngăn trong sổ kho thật): giá trị đã ghi
 * ở sổ không hóa đơn lúc nhập, tiền dòng hóa đơn ứng với số lượng bù, và nhà cung cấp của phiếu nhập.
 */
const OFFSETS_SQL = `
  SELECT l.invoice_id, l.id AS link_id, r.branch_id,
         round(l.offset_qty * coalesce(rl.unit_cost, 0), 2) AS amount,
         round(coalesce(l.offset_issued_qty, 0) * coalesce(rl.unit_cost, 0), 2) AS issued_amount,
         EXISTS (
           SELECT 1 FROM cashflow_vouchers_garage v
            WHERE v.procurement_order_id = r.garage_procurement_order_id
              AND v.is_deleted = false AND v.voucher_type = 'PAYMENT' AND v.status = 'PAID'
         ) AS paid,
         round(coalesce(nullif(ii.pre_vat_amount, 0), l.qty * l.unit_cost)
               * l.offset_qty / nullif(l.qty, 0), 2) AS invoice_amount,
         ${activePartnerSql('r.supplier_id')} AS partner_id,${ITEM_ACCOUNT_COLUMNS}
    FROM invoice_item_links_garage l
    JOIN finance_invoice_items ii ON ii.id = l.invoice_item_id
    JOIN goods_receipt_lines_garage rl ON rl.id = l.offset_receipt_line_id
    JOIN goods_receipts_garage r ON r.id = rl.garage_goods_receipt_id${itemAccountJoins('l.item_code')}
   WHERE l.invoice_id = ANY($1::uuid[]) AND l.offset_posting_id IS NOT NULL
   ORDER BY l.invoice_id, l.id
`;

const groupByInvoice = <T extends { invoice_id: string }>(
  rows: T[],
): Map<string, T[]> => {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.invoice_id) ?? [];
    list.push(row);
    map.set(row.invoice_id, list);
  }
  return map;
};

/** Nguồn hạch toán: hóa đơn mua và bán (`finance_invoices`), chỉ đọc. */
@Injectable()
export class InvoicePostingSourceAdapter implements PostingSourcePort {
  readonly scope = 'INVOICE' as const;

  constructor(private readonly rules: PostingRuleReaderService) {}

  async find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]> {
    const rows: InvoiceSourceRow[] = await manager.query(
      `${selectSql(
        `AND i.invoice_date BETWEEN $2 AND $3
         AND ($4::uuid[] IS NULL OR i.id = ANY($4::uuid[]))`,
      )} ORDER BY i.invoice_date, i.id LIMIT $5`,
      [
        NETOFF_BLOCKED_TAX_STATUSES,
        range.dateFrom,
        range.dateTo,
        range.ids?.length ? range.ids : null,
        limit,
      ],
    );
    return this.build(manager, rows);
  }

  async load(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingSource | null> {
    if (sourceType !== 'INVOICE') return null;
    const rows: InvoiceSourceRow[] = await manager.query(
      selectSql('AND i.id = $2'),
      [NETOFF_BLOCKED_TAX_STATUSES, sourceId],
    );
    return (await this.build(manager, rows))[0] ?? null;
  }

  /** Dựng nguồn hóa đơn rồi thay phần tài sản của đơn mua chung bằng TK treo chờ hóa đơn. */
  private async build(
    manager: EntityManager,
    rows: InvoiceSourceRow[],
  ): Promise<PostingSource[]> {
    const sources = await this.buildBase(manager, rows);
    const purchaseIds = rows
      .filter((r) => r.direction === 'IN')
      .map((r) => r.id);
    if (!purchaseIds.length) return sources;
    const orders: AssetOrderRow[] = await manager.query(ASSET_ORDERS_SQL, [
      purchaseIds,
    ]);
    if (!orders?.length) return sources;
    const { purchaseAccrualId } = await this.rules.defaults(manager);
    const orderOf = new Map(orders.map((o) => [o.invoice_id, o]));
    return sources.map((source) =>
      withAssetOrder(
        source,
        orderOf.get(source.sourceId),
        purchaseAccrualId ?? null,
      ),
    );
  }

  private async buildBase(
    manager: EntityManager,
    rows: InvoiceSourceRow[],
  ): Promise<PostingSource[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const items: InvoiceItemRow[] = await manager.query(ITEMS_SQL, [ids]);
    const purchaseIds = rows
      .filter((r) => r.direction === 'IN')
      .map((r) => r.id);
    const accepted: InvoiceAcceptedRow[] = purchaseIds.length
      ? await manager.query(ACCEPTED_SQL, [purchaseIds])
      : [];
    const offsets: InvoiceOffsetRow[] =
      purchaseIds.length && items.length
        ? await manager.query(OFFSETS_SQL, [purchaseIds])
        : [];
    const accrualOf = await this.accruals(manager, rows, items);
    if (!items.length && !accepted.length && !accrualOf.size) {
      return rows.map((row) => toInvoiceSource(row));
    }
    const itemsOf = groupByInvoice(items);
    const acceptedOf = groupByInvoice(accepted);
    const offsetsOf = groupByInvoice(offsets);
    const branchId = items.length
      ? (await resolveGarageBranch(manager)).branchId
      : null;
    const defaults =
      accepted.length || offsets.length
        ? await this.rules.defaults(manager)
        : null;
    const payableId = defaults?.payableId ?? '';
    return rows.map((row) =>
      toInvoiceSource(
        row,
        itemsOf.get(row.id),
        branchId,
        acceptedOf.has(row.id)
          ? { rows: acceptedOf.get(row.id)!, payableId }
          : undefined,
        offsetsOf.has(row.id)
          ? {
              rows: offsetsOf.get(row.id)!,
              payableId,
              bookTransferId: defaults?.bookTransferId ?? null,
            }
          : undefined,
        accrualOf.get(row.id),
      ),
    );
  }

  /**
   * Phần treo chờ hóa đơn mà từng hóa đơn phải tất toán. Chưa bật hoặc danh mục chưa có TK treo thì rỗng.
   * Hóa đơn mua trước ngày bật giữ cách ghi thẳng vào hàng tồn, trừ khi đơn mua đã có phiếu nhập từ ngày bật
   * hoặc hóa đơn đã khớp phiếu nhập từ ngày bật (phiếu đó đã ghi tăng hàng tồn và treo). Phần hàng nhập trước ngày bật do `purchaseAccrualParts` tách ra.
   */
  private async accruals(
    manager: EntityManager,
    rows: InvoiceSourceRow[],
    items: InvoiceItemRow[],
  ): Promise<Map<string, InvoiceAccrualContext>> {
    const result = new Map<string, InvoiceAccrualContext>();
    const from = invoiceAccrualFrom();
    if (!from) return result;
    const matched = new Set(items.map((i) => i.invoice_id));
    const purchases = rows.filter(
      (r) => r.direction === 'IN' && matched.has(r.id),
    );
    const saleIds = rows.filter((r) => r.direction === 'OUT').map((r) => r.id);
    const casesFrom = parseCaseStockIssueFrom(
      process.env.GARAGE_CASE_STOCK_ISSUE_FROM,
    );
    const receipts: AccruedReceiptRow[] = purchases.length
      ? await manager.query(ACCRUED_RECEIPTS_SQL, [
          purchases.map((r) => r.id),
          from,
        ])
      : [];
    const matches: MatchedReceiptRow[] = purchases.length
      ? await manager.query(MATCHED_RECEIPTS_SQL, [
          purchases.map((r) => r.id),
          from,
        ])
      : [];
    const cases: AccruedCaseRow[] =
      saleIds.length && casesFrom
        ? await manager.query(
            accruedCasesSql(casesFrom, from, partnerOfGarageCaseSql('c')),
            [saleIds, NETOFF_BLOCKED_TAX_STATUSES],
          )
        : [];
    if (!purchases.length && !cases.length) return result;
    const { purchaseAccrualId, saleAccrualId, receivableId } =
      await this.rules.defaults(manager);
    const receiptsOf = groupByInvoice(receipts);
    const matchesOf = groupByInvoice(matches);
    for (const { id, invoice_date } of purchaseAccrualId ? purchases : []) {
      const own = receiptsOf.get(id) ?? [];
      const matched = matchesOf.get(id) ?? [];
      const accrued = [...own, ...matched].some((r) => !r.before_start);
      if (!accrued && !accruesOn(invoice_date, from)) continue;
      result.set(id, {
        purchase: {
          accountId: purchaseAccrualId!,
          receipts: own,
          matches: matched,
        },
      });
    }
    if (saleAccrualId) {
      for (const [id, own] of groupByInvoice(cases)) {
        result.set(id, {
          sale: { accountId: saleAccrualId, receivableId, cases: own },
        });
      }
    }
    return result;
  }
}
