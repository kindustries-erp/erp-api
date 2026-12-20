import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  JournalSourceType,
  PostingPrebuiltLine,
  PostingSource,
  PostingSourcePort,
  PostingSyncRange,
  RuleSide,
} from '@/v2/core/flows/posting';
import { resolveGarageItemAccounts } from '@/v2/modules/items-garage/helpers/garage-item-account.resolver';

const VN_DATE = `(v.voucher_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

/**
 * Phiếu xuất kho garage đã ghi sổ và sinh từ phiếu dịch vụ. Chi nhánh lấy theo phiếu dịch vụ (sổ kho garage
 * dùng chung, không gắn chi nhánh); có hóa đơn bán ra liên kết với phiếu thì là giao dịch có hóa đơn.
 */
const headerSql = (where: string) => `
  SELECT v.id, v.voucher_no, to_char(${VN_DATE}, 'YYYY-MM-DD') AS voucher_date,
         v.partner_name, c.case_code, c.branch_id,
         EXISTS (SELECT 1 FROM case_invoice_links_garage k
                  WHERE k.case_id = c.id AND k.link_type = 'OUT') AS has_invoice
    FROM garage_stock_issues v
    JOIN cases_garage c ON c.id = v.source_id
   WHERE v.is_deleted = false
     AND v.status = 'POSTED'
     AND v.source_type = 'GARAGE_CASE'
     ${where}
`;

/** Dòng phiếu xuất kèm tài khoản ghi đè trên mã hàng và tài khoản của nhóm hàng. */
const LINES_SQL = `
  SELECT l.voucher_id, l.item_code, l.amount,
         i.inventory_account_id, i.cogs_account_id,
         g.inventory_account_id AS group_inventory_account_id,
         g.cogs_account_id AS group_cogs_account_id,
         g.is_active AS group_is_active
    FROM garage_stock_issue_lines l
    LEFT JOIN items_garage i ON i.item_code = l.item_code AND i.is_deleted = false
    LEFT JOIN item_groups_garage g
           ON g.group_code = upper(i.item_group) AND g.is_deleted = false
   WHERE l.voucher_id = ANY($1::uuid[])
   ORDER BY l.voucher_id, l.line_no
`;

export interface StockIssueHeaderRow {
  id: string;
  voucher_no: string;
  voucher_date: string;
  partner_name: string | null;
  case_code: string;
  branch_id: string | null;
  has_invoice: boolean;
}

export interface StockIssueLineRow {
  voucher_id: string;
  item_code: string;
  amount: string | number;
  inventory_account_id: string | null;
  cogs_account_id: string | null;
  group_inventory_account_id: string | null;
  group_cogs_account_id: string | null;
  group_is_active: boolean | null;
}

const cents = (value: string | number): number =>
  Math.round((Number(value) || 0) * 100);

/**
 * Hàm thuần: phiếu xuất + dòng → nguồn hạch toán Nợ giá vốn / Có hàng tồn kho, gộp theo tài khoản.
 * Giá trị là `amount` của dòng (giá vốn bình quân lúc ghi sổ). Mã hàng thiếu tài khoản: dòng để trống
 * tài khoản và báo `ITEM_ACCOUNT_MISSING`. Phiếu không có giá trị thì trả `null`.
 */
export function toStockIssueSource(
  header: StockIssueHeaderRow,
  rows: StockIssueLineRow[],
): PostingSource | null {
  const sums = new Map<string, number>();
  const add = (side: RuleSide, accountId: string | null, value: number) => {
    const key = `${side}|${accountId ?? ''}`;
    sums.set(key, (sums.get(key) ?? 0) + value);
  };
  let total = 0;
  let missing = false;
  for (const row of rows) {
    const value = cents(row.amount);
    if (value <= 0) continue;
    const accounts = resolveGarageItemAccounts(
      {
        inventoryAccountId: row.inventory_account_id,
        cogsAccountId: row.cogs_account_id,
      },
      {
        inventoryAccountId: row.group_inventory_account_id,
        cogsAccountId: row.group_cogs_account_id,
        isActive: row.group_is_active ?? false,
      },
    );
    if (!accounts.cogsAccountId || !accounts.inventoryAccountId) missing = true;
    add('DEBIT', accounts.cogsAccountId, value);
    add('CREDIT', accounts.inventoryAccountId, value);
    total += value;
  }
  if (total <= 0) return null;
  const lines: PostingPrebuiltLine[] = [...sums.entries()].map(
    ([key, value]) => {
      const [side, accountId] = key.split('|');
      return {
        side: side as RuleSide,
        accountId: accountId || null,
        amount: value / 100,
      };
    },
  );
  return {
    sourceType: 'STOCK_ISSUE',
    sourceId: header.id,
    scope: 'STOCK',
    direction: 'OUT',
    classificationCode: null,
    total: total / 100,
    preVat: total / 100,
    vat: 0,
    moneyAccountId: null,
    settlements: [],
    date: header.voucher_date,
    documentDate: header.voucher_date,
    description: `${header.voucher_no}_Giá vốn phụ tùng xuất theo phiếu dịch vụ ${header.case_code}`,
    subjectName: header.partner_name?.trim() || null,
    reference: header.voucher_no,
    branchIds: header.branch_id ? [header.branch_id] : [],
    invoiceFlag: header.has_invoice ? 1 : 0,
    lines,
    warnings: missing ? ['ITEM_ACCOUNT_MISSING'] : [],
  };
}

/** Nguồn hạch toán: phiếu xuất kho garage theo phiếu dịch vụ, chỉ đọc. */
@Injectable()
export class StockIssuePostingSourceAdapter implements PostingSourcePort {
  readonly scope = 'STOCK' as const;

  async find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]> {
    const headers: StockIssueHeaderRow[] = await manager.query(
      `${headerSql(
        `AND ${VN_DATE} BETWEEN $1 AND $2
         AND ($3::uuid[] IS NULL OR v.id = ANY($3::uuid[]))`,
      )} ORDER BY v.voucher_date, v.id LIMIT $4`,
      [
        range.dateFrom,
        range.dateTo,
        range.ids?.length ? range.ids : null,
        limit,
      ],
    );
    return this.build(manager, headers);
  }

  async load(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingSource | null> {
    if (sourceType !== 'STOCK_ISSUE') return null;
    const headers: StockIssueHeaderRow[] = await manager.query(
      headerSql('AND v.id = $1'),
      [sourceId],
    );
    return (await this.build(manager, headers))[0] ?? null;
  }

  private async build(
    manager: EntityManager,
    headers: StockIssueHeaderRow[],
  ): Promise<PostingSource[]> {
    if (!headers.length) return [];
    const rows: StockIssueLineRow[] = await manager.query(LINES_SQL, [
      headers.map((h) => h.id),
    ]);
    const byVoucher = new Map<string, StockIssueLineRow[]>();
    for (const row of rows) {
      const list = byVoucher.get(row.voucher_id) ?? [];
      list.push(row);
      byVoucher.set(row.voucher_id, list);
    }
    return headers
      .map((h) => toStockIssueSource(h, byVoucher.get(h.id) ?? []))
      .filter((s): s is PostingSource => s !== null);
  }
}
