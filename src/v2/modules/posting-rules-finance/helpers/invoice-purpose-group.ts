/** Phân loại của hóa đơn, suy từ tài khoản của mục đích. Web dịch mã ra chữ. */
export type InvoicePurposeGroup =
  | 'GOODS'
  | 'TOOLS'
  | 'ASSET'
  | 'COGS'
  | 'EXPENSE'
  | 'REVENUE'
  | 'OTHER_INCOME'
  | 'OTHER';

/** Đầu mã tài khoản → phân loại. Đầu dài đứng trước đầu ngắn. */
const GROUP_BY_PREFIX: readonly [prefix: string, group: InvoicePurposeGroup][] =
  [
    ['153', 'TOOLS'],
    ['632', 'COGS'],
    ['711', 'OTHER_INCOME'],
    ['15', 'GOODS'],
    ['21', 'ASSET'],
    ['24', 'ASSET'],
    ['51', 'REVENUE'],
    ['6', 'EXPENSE'],
    ['8', 'EXPENSE'],
  ];

export const invoicePurposeGroupOf = (
  accountCode: string,
): InvoicePurposeGroup =>
  GROUP_BY_PREFIX.find(([prefix]) => accountCode.startsWith(prefix))?.[1] ??
  'OTHER';

/**
 * Cùng cách tính, cho bảng hóa đơn lọc và xếp: hóa đơn mua lấy vế Nợ trước thuế, hóa đơn bán lấy vế Có trước thuế
 * trong quy tắc hạch toán của mục đích. `categoryId` và `direction` là biểu thức cột của hóa đơn.
 */
export const invoicePurposeGroupSql = (
  categoryId: string,
  direction: string,
): string => `(SELECT CASE ${GROUP_BY_PREFIX.map(
  ([prefix, group]) => `WHEN ga.account_code LIKE '${prefix}%' THEN '${group}'`,
).join(' ')} ELSE 'OTHER' END
  FROM categories_management gc
  JOIN posting_rules_finance gr
    ON gr.scope = 'INVOICE' AND gr.direction = ${direction} AND gr.classification_code = gc.code
   AND gr.is_active = true AND gr.is_deleted = false
  JOIN posting_rule_lines_finance gl
    ON gl.rule_id = gr.id AND gl.amount_base <> 'VAT'
   AND gl.side = CASE WHEN ${direction} = 'IN' THEN 'DEBIT' ELSE 'CREDIT' END
  JOIN chart_of_accounts_management ga ON ga.id = gl.account_id AND ga.is_deleted = false
 WHERE gc.id = ${categoryId} AND gc.is_deleted = false
 ORDER BY gl.sort LIMIT 1)`;
