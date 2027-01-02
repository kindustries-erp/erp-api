import type {
  PostingInvoiceFlag,
  PostingPrebuiltLine,
  PostingWarningCode,
  RuleSide,
} from '@/v2/core/flows/posting';
import {
  type EffectiveGarageItemAccounts,
  resolveGarageItemAccounts,
} from '@/v2/modules/items-garage/helpers/garage-item-account.resolver';

/** Cột tài khoản của mã hàng (`i`) và nhóm hàng (`g`), dùng chung cho mọi câu đọc dòng hàng garage. */
export const ITEM_ACCOUNT_COLUMNS = `
         i.inventory_account_id, i.revenue_account_id, i.cogs_account_id,
         g.inventory_account_id AS group_inventory_account_id,
         g.revenue_account_id AS group_revenue_account_id,
         g.cogs_account_id AS group_cogs_account_id,
         g.is_active AS group_is_active`;

export const itemAccountJoins = (itemCode: string) => `
    LEFT JOIN items_garage i ON i.item_code = ${itemCode} AND i.is_deleted = false
    LEFT JOIN item_groups_garage g
           ON g.group_code = upper(i.item_group) AND g.is_deleted = false`;

export interface ItemAccountRow {
  inventory_account_id: string | null;
  revenue_account_id: string | null;
  cogs_account_id: string | null;
  group_inventory_account_id: string | null;
  group_revenue_account_id: string | null;
  group_cogs_account_id: string | null;
  group_is_active: boolean | null;
}

export const accountsOfRow = (
  row: ItemAccountRow,
): EffectiveGarageItemAccounts =>
  resolveGarageItemAccounts(
    {
      inventoryAccountId: row.inventory_account_id,
      revenueAccountId: row.revenue_account_id,
      cogsAccountId: row.cogs_account_id,
    },
    {
      inventoryAccountId: row.group_inventory_account_id,
      revenueAccountId: row.group_revenue_account_id,
      cogsAccountId: row.group_cogs_account_id,
      isActive: row.group_is_active ?? false,
    },
  );

/**
 * Dòng sổ kho của chứng từ: số lượng, giá và ngăn hóa đơn đúng như lúc ghi sổ. Đọc thẳng sổ để phần
 * xuất từ hai ngăn không phải lưu lại trên dòng phiếu.
 * Bỏ dòng `TRANSFER` (chuyển kho trong chi nhánh): giá trị tồn của chi nhánh không đổi. `$1` loại chứng từ, `$2` danh sách id.
 */
export const STOCK_LEDGER_SQL = `
  SELECT t.document_id, t.item_code, t.invoice_flag, t.branch_id,
         (t.qty_in > 0) AS is_in,
         round((t.qty_in + t.qty_out) * t.unit_cost, 2) AS amount,${ITEM_ACCOUNT_COLUMNS}
    FROM garage_stock_transactions t${itemAccountJoins('t.item_code')}
   WHERE t.document_type = $1
     AND t.document_id = ANY($2::uuid[])
     AND t.transaction_type NOT LIKE '%\\_CANCEL'
     AND t.transaction_type <> 'TRANSFER'
   ORDER BY t.document_id, t.created_at, t.id
`;

export interface StockLedgerRow extends ItemAccountRow {
  document_id: string;
  item_code: string;
  branch_id?: string | null;
  invoice_flag: number;
  is_in: boolean;
  amount: string | number;
}

export const toFlag = (value: unknown): PostingInvoiceFlag =>
  Number(value) === 1 ? 1 : 0;

const cents = (value: string | number): number =>
  Math.round((Number(value) || 0) * 100);

/** Gom dòng bút toán theo vế, tài khoản và cờ hóa đơn; cộng theo xu để không lệch số lẻ. */
export class PostingLineBag {
  private readonly sums = new Map<
    string,
    Omit<PostingPrebuiltLine, 'amount'> & { value: number }
  >();
  private missing = false;
  private debit = 0;

  /** `accountId` null là chưa cấu hình tài khoản của mã hàng: dòng rơi vào tài khoản tạm và có cảnh báo. */
  add(
    side: RuleSide,
    accountId: string | null,
    amount: string | number,
    invoiceFlag: PostingInvoiceFlag,
    branchId?: string,
  ): void {
    if (!accountId) this.missing = true;
    this.put(side, accountId, amount, invoiceFlag, branchId);
  }

  /** Vế đối ứng chưa xác định: để kế toán chọn (tài khoản tạm), không phải lỗi cấu hình mã hàng. */
  addTemp(
    side: RuleSide,
    amount: string | number,
    invoiceFlag: PostingInvoiceFlag,
    branchId?: string,
  ): void {
    this.put(side, null, amount, invoiceFlag, branchId);
  }

  get total(): number {
    return this.debit / 100;
  }

  get warnings(): PostingWarningCode[] {
    return this.missing ? ['ITEM_ACCOUNT_MISSING'] : [];
  }

  get lines(): PostingPrebuiltLine[] {
    return [...this.sums.values()].map(({ value, ...line }) => ({
      ...line,
      amount: value / 100,
    }));
  }

  private put(
    side: RuleSide,
    accountId: string | null,
    amount: string | number,
    invoiceFlag: PostingInvoiceFlag,
    branchId?: string,
  ): void {
    const value = cents(amount);
    if (value <= 0) return;
    if (side === 'DEBIT') this.debit += value;
    const key = `${side}|${accountId ?? ''}|${invoiceFlag}|${branchId ?? ''}`;
    const found = this.sums.get(key);
    if (found) found.value += value;
    else
      this.sums.set(key, {
        side,
        accountId,
        invoiceFlag,
        value,
        ...(branchId && { branchId }),
      });
  }
}
