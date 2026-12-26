import type {
  PostingPrebuiltLine,
  PostingSource,
} from '@/v2/core/flows/posting';
import { activePartnerSql } from './posting-partner.sql';

/** Tài khoản ghi tăng: 211 cho tài sản cố định, 242 cho công cụ dụng cụ. */
export const ASSET_ACCOUNTS_SQL = `
  SELECT (SELECT id FROM chart_of_accounts_management
           WHERE account_code = '211' AND is_deleted = false LIMIT 1) AS fixed_id,
         (SELECT id FROM chart_of_accounts_management
           WHERE account_code = '242' AND is_deleted = false LIMIT 1) AS tool_id
`;

/**
 * Phần tài sản (gồm chi phí kèm theo) của đơn mua chung gắn hóa đơn (`$1`). Đơn đã đóng thiếu chỉ tính phần
 * đã nhận. Lấy theo đơn chứ không theo lần nhận nên hóa đơn về trước hay sau khi nhận đều ghi giống nhau.
 */
export const ASSET_ORDERS_SQL = `
  SELECT o.supplier_invoice_id AS invoice_id, o.branch_id, o.total_amount AS order_amount,
         ${activePartnerSql('o.supplier_id')} AS partner_id,
         CASE WHEN o.status = 'CLOSED' AND o.close_reason IS NOT NULL
              THEN (SELECT coalesce(sum(a.amount), 0) FROM proc_order_acceptances_erp a
                     WHERE a.order_id = o.id AND a.is_voided = false)
              ELSE (SELECT coalesce(sum(l.amount), 0) FROM proc_order_lines_erp l
                     WHERE l.order_id = o.id AND l.line_type IN ('ASSET', 'ASSET_COST'))
          END AS asset_amount
    FROM proc_orders_erp o
   WHERE o.supplier_invoice_id = ANY($1::uuid[]) AND o.is_deleted = false
     AND o.status NOT IN ('CANCELLED', 'REJECTED')
`;

export interface AssetOrderRow {
  invoice_id: string;
  branch_id: string | null;
  partner_id: string | null;
  order_amount: string | number | null;
  asset_amount: string | number | null;
}

/**
 * Hóa đơn của đơn mua tài sản: phần tài sản ghi Nợ 335 (đã hoặc sẽ ghi tăng lúc nhận hàng) thay cho tài khoản
 * của quy tắc, để tài sản chỉ ghi một lần. Đối tượng trên hóa đơn khác nhà cung cấp của đơn thì chuyển số treo.
 */
export function withAssetOrder(
  source: PostingSource,
  order: AssetOrderRow | undefined,
  accrualId: string | null,
): PostingSource {
  const ordered = Number(order?.asset_amount) || 0;
  if (!order || ordered <= 0) return source;
  const amount = Math.min(ordered, source.preVat);
  const partnerId = source.partnerId ?? null;
  const moved: PostingPrebuiltLine[] =
    accrualId && order.partner_id && order.partner_id !== partnerId
      ? (['DEBIT', 'CREDIT'] as const).map((side) => ({
          side,
          accountId: accrualId,
          amount,
          description: 'Chuyển số chờ hóa đơn sang đối tượng của hóa đơn',
          invoiceFlag: 1,
          ...(side === 'DEBIT' && { partnerId: order.partner_id }),
        }))
      : [];
  const branchIds = source.branchIds.length
    ? source.branchIds
    : order.branch_id
      ? [order.branch_id]
      : [];
  const warnings = [...(source.warnings ?? [])];
  // Lệch làm tròn trong 1đ thì không cảnh báo.
  if (Math.abs(source.preVat - (Number(order.order_amount) || 0)) > 1) {
    warnings.push('ASSET_PRICE_DIFF');
  }
  if (order.branch_id && !branchIds.includes(order.branch_id)) {
    warnings.push('BRANCH_MISMATCH');
  }
  const extraLines = [...(source.extraLines ?? []), ...moved];
  return {
    ...source,
    branchIds,
    itemLines: [...(source.itemLines ?? []), { accountId: accrualId, amount }],
    ...(extraLines.length > 0 && { extraLines }),
    ...(warnings.length > 0 && { warnings: [...new Set(warnings)] }),
  };
}
