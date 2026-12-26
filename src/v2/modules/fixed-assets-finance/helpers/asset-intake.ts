import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FixedAsset } from '../entities/fixed-asset.entity';
import type { AssetClass } from '../fixed-assets.constants';
import { defaultAssetAccounts } from './asset-accounts.helper';
import { nextAssetCodes } from './asset-code.helper';
import { recordAssetEvents } from './asset-events.helper';

export interface AcceptedAssetRow {
  acceptance_id: string;
  qty: string | number;
  amount: string | number;
  invoice_status: 'PENDING' | 'NONE';
  accepted_day: string;
  order_id: string;
  branch_id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  asset_class: AssetClass;
  asset_category_id: string | null;
  name: string;
  months: number | null;
  category_expense_id: string | null;
  category_accumulated_id: string | null;
}

/** Lần nhận tài sản còn hiệu lực của đơn (`$1`) mà chưa có thẻ. */
const PENDING_SQL = `
  SELECT a.id AS acceptance_id, a.qty, a.amount, a.invoice_status, o.id AS order_id, o.branch_id,
         to_char(a.accepted_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS accepted_day,
         o.supplier_id, o.supplier_name, l.asset_class, l.asset_category_id,
         left(coalesce(nullif(trim(l.item_name), ''), nullif(trim(l.description), ''), 'Tài sản ' || o.order_no), 255) AS name,
         c.default_months AS months, c.expense_account_id AS category_expense_id,
         c.accumulated_account_id AS category_accumulated_id
    FROM proc_order_acceptances_erp a
    JOIN proc_orders_erp o ON o.id = a.order_id
    JOIN proc_order_lines_erp l ON l.id = a.order_line_id AND l.line_type = 'ASSET'
    LEFT JOIN fixed_asset_categories_finance c ON c.id = l.asset_category_id
   WHERE a.order_id = $1 AND a.is_voided = false
     AND NOT EXISTS (SELECT 1 FROM fixed_assets_finance f
                      WHERE f.acceptance_id = a.id AND f.is_deleted = false)
   ORDER BY a.accepted_at, l.line_no
`;

/** Chia giá gốc của lần nhận cho từng cái, làm tròn đồng, cái cuối nhận phần lẻ. */
export function unitCosts(amount: number, qty: number): number[] {
  const each = Math.floor(amount / qty);
  return Array.from({ length: qty }, (_, i) =>
    i === qty - 1 ? Math.round((amount - each * (qty - 1)) * 100) / 100 : each,
  );
}

/** Mỗi cái đã nhận thành một thẻ nháp. Gọi trong transaction nhận hàng nên không có lần nhận nào thiếu thẻ. */
export async function createDraftAssets(
  m: EntityManager,
  orderId: string,
  actorId: string | null,
): Promise<number> {
  const rows: AcceptedAssetRow[] = await m.query(PENDING_SQL, [orderId]);
  let created = 0;
  for (const row of rows) {
    const qty = Math.round(Number(row.qty));
    const accounts = await defaultAssetAccounts(m, row.asset_class);
    const codes = await nextAssetCodes(
      m,
      row.asset_class,
      qty,
      row.accepted_day,
    );
    const saved = await m.save(
      FixedAsset,
      unitCosts(Number(row.amount), qty).map((originalCost, i) =>
        m.create(FixedAsset, {
          assetCode: codes[i],
          name: row.name,
          assetClass: row.asset_class,
          categoryId: row.asset_category_id,
          branchId: row.branch_id,
          invoiceFlag: row.invoice_status === 'NONE' ? 0 : 1,
          status: 'DRAFT',
          sourceType: 'PURCHASE',
          orderId: row.order_id,
          acceptanceId: row.acceptance_id,
          unitNo: i + 1,
          supplierId: row.supplier_id,
          supplierName: row.supplier_name,
          originalCost,
          months: row.months,
          // TK giá gốc theo bút toán ghi tăng; hai TK còn lại lấy theo nhóm.
          assetAccountId: accounts.assetAccountId,
          accumulatedAccountId:
            row.asset_class === 'TOOL'
              ? accounts.assetAccountId
              : (row.category_accumulated_id ?? accounts.accumulatedAccountId),
          expenseAccountId:
            row.category_expense_id ?? accounts.expenseAccountId,
          isDeleted: false,
          createdBy: actorId,
          extraData: {},
        }),
      ),
      { chunk: 100 },
    );
    await recordAssetEvents(
      m,
      saved.map((a) => ({
        assetId: a.id,
        eventType: 'CREATED',
        eventDate: row.accepted_day,
        actorId,
      })),
    );
    created += saved.length;
  }
  return created;
}

/** Hủy lần nhận: bỏ thẻ nháp; có thẻ đã đưa vào dùng, đã thanh lý hoặc đã có biến động thì chặn. */
export async function releaseDraftAssets(
  m: EntityManager,
  acceptanceId: string,
): Promise<void> {
  const assets = await m.find(FixedAsset, {
    where: { acceptanceId, isDeleted: false },
    lock: { mode: 'pessimistic_write' },
  });
  if (!assets.length) return;
  const used = assets
    .filter((a) => a.status !== 'DRAFT')
    .map((a) => a.assetCode);
  if (used.length) {
    throw new ConflictException(
      `Tài sản ${used.join(', ')} đã đưa vào sử dụng, không hủy lần nhận được`,
    );
  }
  const [moved] = (await m.query(
    `SELECT count(*)::int AS count FROM fixed_asset_movements_finance
      WHERE asset_id = ANY($1::uuid[]) AND status = 'POSTED'`,
    [assets.map((a) => a.id)],
  )) as { count: number }[];
  if (moved?.count) {
    throw new ConflictException(
      'Tài sản của lần nhận đã có phiếu điều chỉnh, hãy hủy phiếu trước',
    );
  }
  await m.save(
    FixedAsset,
    assets.map((a) => Object.assign(a, { isDeleted: true })),
  );
}
