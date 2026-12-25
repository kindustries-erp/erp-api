import type {
  PostingItemLine,
  PostingPrebuiltLine,
  PostingWarningCode,
} from '@/v2/core/flows/posting';
import {
  ACTIVE_CASE_INVOICE_SQL,
  activeInvoiceSql,
} from './case-out-invoice.sql';
import { activePartnerSql } from './posting-partner.sql';

/** Biến môi trường: ngày (giờ Việt Nam) bắt đầu ghi treo 335 / 3387. Trống là tắt, giữ cách ghi cũ. */
export const INVOICE_ACCRUAL_FROM_ENV = 'GARAGE_INVOICE_ACCRUAL_FROM';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` hoặc null. Chỉ nhận đúng dạng ngày vì giá trị được ghép vào câu SQL. */
export function invoiceAccrualFrom(
  raw: string | undefined = process.env[INVOICE_ACCRUAL_FROM_ENV],
): string | null {
  const value = raw?.trim() ?? '';
  if (!DAY.test(value) || Number.isNaN(Date.parse(value))) return null;
  return value;
}

export const accruesOn = (day: string, from: string | null): boolean =>
  from !== null && day >= from;

const CASE_DAY_SQL = `to_char(coalesce(c.completed_at, c.delivered_at, c.updated_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;

/** Ngày hạch toán doanh thu của phiếu dịch vụ (`c`). */
export const caseEntryDaySql = CASE_DAY_SQL;

/** Phải thu của phiếu dịch vụ (`c`): khách trả cộng bảo hiểm trả. */
export const CASE_RECEIVABLE_SQL = `coalesce(c.customer_receivable_amount + coalesce(c.insurer_receivable_amount, 0),
                    c.insurer_receivable_amount, c.total_amount_with_tax, 0)`;

export const CASE_WANTS_INVOICE_SQL = `coalesce(c.quote_detail->>'wantsInvoice', 'false') = 'true'`;

/** Phiếu dịch vụ (`c`) đã hoàn thành và thuộc phạm vi hạch toán (tạo từ ngày bật trừ kho). */
export const completedCaseSql = (createdFrom: Date): string => `
     c.is_deleted = false AND c.external_deleted_at IS NULL
       AND c.status = 'COMPLETED'
       AND c.created_at >= '${createdFrom.toISOString()}'::timestamptz`;

/**
 * Phiếu ghi treo 3387: khách muốn xuất hóa đơn, hoàn thành từ ngày bật và lúc hoàn thành chưa gắn hóa đơn bán.
 * Hóa đơn gắn sau khi hoàn thành không làm mất bút toán treo; hóa đơn gắn trước thì ghi thẳng doanh thu, không treo.
 */
export const caseAccruedSql = (from: string | null): string =>
  from === null
    ? 'false'
    : `(${CASE_WANTS_INVOICE_SQL} AND ${CASE_DAY_SQL} >= '${from}'
        AND NOT ${activeInvoiceSql('AND k.created_at < coalesce(c.completed_at, c.delivered_at)')})`;

/** Phiếu dịch vụ có bút toán riêng: đang ghi treo, hoặc không có hóa đơn bán hiệu lực. */
export const casePostsSql = (from: string | null): string =>
  `(${caseAccruedSql(from)} OR NOT ${ACTIVE_CASE_INVOICE_SQL})`;

/**
 * Giá vốn của phiếu xuất (`v`) thuộc sổ có hóa đơn: phiếu dịch vụ đã có hóa đơn bán, hoặc sẽ xuất hóa đơn
 * (cùng sổ với doanh thu treo).
 */
export const issueHasInvoiceSql = (from: string | null, day: string): string =>
  from === null
    ? ACTIVE_CASE_INVOICE_SQL
    : `(${ACTIVE_CASE_INVOICE_SQL} OR (c.id IS NOT NULL AND ${CASE_WANTS_INVOICE_SQL} AND ${day} >= '${from}'))`;

/**
 * Phiếu ghi treo mà hóa đơn bán (`$1`) phải tất toán. Mỗi phiếu chỉ tất toán một lần, ở hóa đơn hiệu lực gắn
 * vào phiếu sớm nhất, nên gắn thêm hóa đơn không làm đổi bút toán của hóa đơn trước.
 */
export const accruedCasesSql = (
  createdFrom: Date,
  from: string,
  partnerSql: string,
): string => `
  SELECT x.* FROM (
    SELECT DISTINCT ON (c.id) c.id AS case_id, k.invoice_id, c.case_code, c.branch_id,
           ${CASE_RECEIVABLE_SQL} AS amount, ${partnerSql} AS partner_id
      FROM cases_garage c
      JOIN case_invoice_links_garage k ON k.case_id = c.id AND k.link_type = 'OUT'
      JOIN finance_invoices inv ON inv.id = k.invoice_id
     WHERE c.id IN (SELECT s.case_id FROM case_invoice_links_garage s
                     WHERE s.link_type = 'OUT' AND s.invoice_id = ANY($1::uuid[]))
       AND inv.is_deleted = false AND inv.total_amount > 0
       AND coalesce(inv.tax_invoice_status, 0) <> ALL($2::int[])
       AND ${completedCaseSql(createdFrom)}
       AND ${caseAccruedSql(from)}
     ORDER BY c.id, k.created_at, k.id
  ) x
   WHERE x.invoice_id = ANY($1::uuid[]) AND x.amount > 0
   ORDER BY x.invoice_id, x.case_code
`;

/**
 * Dòng "Có hóa đơn" của phiếu nhập đã ghi sổ thuộc đơn mua gắn hóa đơn (`$1`): số lượng và giá trị theo mã hàng,
 * tách phần nhập trước ngày bật (`$2`): phần đó không ghi treo nên hóa đơn ghi thẳng vào hàng tồn. Trừ phần đã khớp
 * hóa đơn theo dòng (`MATCHED_RECEIPTS_SQL` tính) và phần đã chốt không có hóa đơn, để không tất toán hai lần.
 */
export const ACCRUED_RECEIPTS_SQL = `
  SELECT g.invoice_id, g.branch_id, g.item_code, g.qty - s.settled AS qty,
         g.amount * (g.qty - s.settled) / g.qty AS amount, g.before_start
    FROM (
      SELECT o.supplier_invoice_id AS invoice_id, r.id AS receipt_id, r.branch_id, t.item_code,
             sum(t.qty_in) AS qty, sum(t.qty_in * t.unit_cost) AS amount,
             to_char(r.receipt_date AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') < $2 AS before_start
        FROM proc_orders_garage o
        JOIN goods_receipts_garage r ON r.garage_procurement_order_id = o.id
         AND r.is_deleted = false AND r.status = 'POSTED'
        JOIN garage_stock_transactions t ON t.document_id = r.id
         AND t.document_type = 'GOODS_RECEIPT_GARAGE' AND t.invoice_flag = 1
         AND t.transaction_type NOT LIKE '%\\_CANCEL'
       WHERE o.supplier_invoice_id = ANY($1::uuid[]) AND o.is_deleted = false
       GROUP BY 1, 2, 3, 4
    ) g
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(
               coalesce((SELECT sum(x.qty) FROM goods_receipt_invoice_matches_garage x
                          WHERE x.receipt_line_id = rl.id AND x.removed_at IS NULL), 0)
             + coalesce((SELECT sum(n.qty) FROM goods_receipt_no_invoice_garage n
                          WHERE n.receipt_line_id = rl.id AND n.reverted_at IS NULL), 0)), 0) AS settled
        FROM goods_receipt_lines_garage rl
       WHERE rl.garage_goods_receipt_id = g.receipt_id
         AND coalesce(rl.item_code, rl.item_name) = g.item_code
    ) s
   WHERE g.qty - s.settled > 0.0005
   ORDER BY 1, 2, 3, 6
`;

/** Phần phiếu nhập đã khớp với từng dòng của hóa đơn (`$1`): giá trị lúc nhập kho; `$2` là ngày bật ghi treo. */
export const MATCHED_RECEIPTS_SQL = `
  SELECT l.invoice_id, x.link_id, r.branch_id, x.qty, round(x.qty * coalesce(rl.unit_cost, 0), 2) AS amount,
         to_char(r.receipt_date AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') < $2 AS before_start,
         ${activePartnerSql('r.supplier_id')} AS partner_id
    FROM goods_receipt_invoice_matches_garage x
    JOIN invoice_item_links_garage l ON l.id = x.link_id
    JOIN goods_receipt_lines_garage rl ON rl.id = x.receipt_line_id
    JOIN goods_receipts_garage r ON r.id = rl.garage_goods_receipt_id
     AND r.is_deleted = false AND r.status = 'POSTED'
   WHERE l.invoice_id = ANY($1::uuid[]) AND x.removed_at IS NULL
   ORDER BY l.invoice_id, x.link_id, x.id
`;

export interface MatchedReceiptRow {
  invoice_id: string;
  link_id: string;
  branch_id: string | null;
  qty: string | number;
  amount: string | number;
  before_start: boolean;
  partner_id: string | null;
}

export interface AccruedReceiptRow {
  invoice_id: string;
  branch_id: string | null;
  item_code: string;
  qty: string | number;
  amount: string | number;
  before_start: boolean;
}

export interface AccruedCaseRow {
  invoice_id: string;
  case_id: string;
  case_code: string | null;
  branch_id: string | null;
  amount: string | number;
  partner_id: string | null;
}

/** Hóa đơn mua: dòng đã ghép mã hàng garage tất toán TK treo thay vì ghi tăng hàng tồn lần nữa. */
export interface PurchaseAccrualContext {
  accountId: string;
  receipts: AccruedReceiptRow[];
  /** Phiếu nhập đã khớp từng dòng hóa đơn. */
  matches?: MatchedReceiptRow[];
  /** Đối tượng của hóa đơn: phiếu nhập ghi treo trên đối tượng khác thì phải chuyển sang. */
  invoicePartnerId?: string | null;
}

/** Hóa đơn bán: tất toán doanh thu treo của các phiếu dịch vụ. */
export interface SaleAccrualContext {
  accountId: string;
  receivableId: string;
  cases: AccruedCaseRow[];
}

export interface AccrualInvoiceItem {
  linkId?: string;
  /** TK giá vốn của mã hàng: nhận chênh lệch giá giữa hóa đơn và phiếu nhập đã khớp. */
  cogsAccountId?: string | null;
  itemCode: string | null;
  qty: number;
  amount: number;
  /** TK hàng tồn của mã hàng, cho phần đang bù phiếu nhập không hóa đơn. */
  inventoryAccountId: string | null;
  /** Tiền dòng hóa đơn ứng với phần bù phiếu nhập không hóa đơn, và phần trong đó vượt giá trị phiếu nhập. */
  offsetAmount: number;
  offsetExcess: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;
const uniqueBranches = (rows: { branch_id: string | null }[]): string[] => [
  ...new Set(rows.map((r) => r.branch_id).filter((id): id is string => !!id)),
];

export interface AccrualParts {
  itemLines: PostingItemLine[];
  extraLines: PostingPrebuiltLine[];
  warnings: PostingWarningCode[];
  branchIds: string[];
}

/** Số lượng đã nhập trước ngày bật theo mã hàng, còn chờ hóa đơn ghi vào hàng tồn. */
function receivedBeforeStart(rows: AccruedReceiptRow[]): Map<string, number> {
  const left = new Map<string, number>();
  for (const row of rows.filter((r) => r.before_start)) {
    left.set(
      row.item_code,
      (left.get(row.item_code) ?? 0) + (Number(row.qty) || 0),
    );
  }
  return left;
}

interface MatchedPart {
  itemLines: PostingItemLine[];
  extraLines: PostingPrebuiltLine[];
  /** Phần tiền và số lượng của dòng hóa đơn đã được phiếu nhập khớp phủ. */
  covered: number;
  coveredQty: number;
  priceDiff: boolean;
}

/**
 * Phần dòng hóa đơn đã khớp phiếu nhập: tất toán TK treo đúng giá trị đã ghi lúc nhập, chênh lệch giá vào giá vốn.
 * Phiếu nhập trước ngày bật chưa ghi treo nên phần của nó vào hàng tồn theo giá hóa đơn.
 */
function matchedPart(
  item: AccrualInvoiceItem,
  context: PurchaseAccrualContext,
): MatchedPart {
  const part: MatchedPart = {
    itemLines: [],
    extraLines: [],
    covered: 0,
    coveredQty: 0,
    priceDiff: false,
  };
  const { accountId } = context;
  const rows = item.linkId
    ? (context.matches ?? []).filter((r) => r.link_id === item.linkId)
    : [];
  for (const row of item.qty > 0 ? rows : []) {
    const qty = Number(row.qty) || 0;
    const invoiced = round((item.amount * qty) / item.qty);
    part.covered = round(part.covered + invoiced);
    part.coveredQty += qty;
    if (row.before_start) {
      part.itemLines.push({
        accountId: item.inventoryAccountId,
        amount: invoiced,
      });
      continue;
    }
    const received = round(Number(row.amount) || 0);
    const diff = round(invoiced - received);
    const settled = Math.min(invoiced, received);
    if (settled > 0) part.itemLines.push({ accountId, amount: settled });
    if (diff > 0) {
      part.itemLines.push({
        accountId: item.cogsAccountId ?? null,
        amount: diff,
      });
    }
    if (diff < 0) {
      const shared = {
        amount: -diff,
        description: 'Hóa đơn thấp hơn giá trị phiếu nhập',
        invoiceFlag: 1 as const,
      };
      part.extraLines.push(
        { side: 'DEBIT', accountId, ...shared },
        { side: 'CREDIT', accountId: item.cogsAccountId ?? null, ...shared },
      );
    }
    // Lệch làm tròn trong 1đ thì không cảnh báo.
    if (Math.abs(diff) > 1) part.priceDiff = true;
    if (
      row.partner_id &&
      row.partner_id !== (context.invoicePartnerId ?? null) &&
      received > 0
    ) {
      const shared = {
        accountId,
        amount: received,
        description: 'Chuyển số chờ hóa đơn sang đối tượng của hóa đơn',
        invoiceFlag: 1 as const,
      };
      part.extraLines.push(
        { side: 'DEBIT', ...shared, partnerId: row.partner_id },
        { side: 'CREDIT', ...shared },
      );
    }
  }
  return part;
}

/**
 * Dòng hàng của hóa đơn mua: phần bù phiếu nhập không hóa đơn và phần nhập trước ngày bật (chưa ghi treo) vào hàng
 * tồn, phần đã khớp phiếu nhập theo `matchedPart`, phần còn lại tất toán TK treo theo tiền hóa đơn.
 */
export function purchaseAccrualParts(
  items: AccrualInvoiceItem[],
  context: PurchaseAccrualContext,
): AccrualParts {
  const itemLines: PostingItemLine[] = [];
  const extraLines: PostingPrebuiltLine[] = [];
  const oldQty = receivedBeforeStart(context.receipts);
  let priceDiff = false;
  for (const item of items) {
    const matched = matchedPart(item, context);
    itemLines.push(...matched.itemLines);
    extraLines.push(...matched.extraLines);
    priceDiff ||= matched.priceDiff;
    const uncovered = round(Math.max(0, item.amount - item.offsetAmount));
    const uncoveredQty =
      item.amount > 0 ? (item.qty * uncovered) / item.amount : 0;
    const open = round(Math.max(0, uncovered - matched.covered));
    const openQty = Math.max(0, uncoveredQty - matched.coveredQty);
    const code = item.itemCode ?? '';
    const directQty = Math.min(oldQty.get(code) ?? 0, openQty);
    const direct = directQty > 0 ? round((open * directQty) / openQty) : 0;
    if (directQty > 0) oldQty.set(code, (oldQty.get(code) ?? 0) - directQty);
    const stocked = round(
      Math.max(
        0,
        Math.min(item.offsetAmount, item.amount) - item.offsetExcess,
      ) + direct,
    );
    const accrued = round(open - direct);
    if (stocked > 0) {
      itemLines.push({ accountId: item.inventoryAccountId, amount: stocked });
    }
    if (accrued <= 0) continue;
    itemLines.push({ accountId: context.accountId, amount: accrued });
    const receipts = context.receipts.filter(
      (r) => r.item_code === item.itemCode && !r.before_start,
    );
    const receivedQty = receipts.reduce((sum, r) => sum + Number(r.qty), 0);
    if (receivedQty <= 0 || item.qty <= 0) continue;
    const received = receipts.reduce((sum, r) => sum + Number(r.amount), 0);
    const diff = Math.abs(item.amount / item.qty - received / receivedQty);
    // Lệch làm tròn trong 1đ của cả dòng thì bỏ qua.
    if (diff * item.qty > 1) priceDiff = true;
  }
  return {
    itemLines,
    extraLines,
    warnings: priceDiff ? ['ACCRUAL_PRICE_DIFF'] : [],
    branchIds: uniqueBranches([
      ...(context.matches ?? []),
      ...context.receipts,
    ]),
  };
}

/** Hóa đơn bán: Nợ TK treo / Có 131 đúng số từng phiếu đã treo, trên đối tượng của phiếu. */
export function saleAccrualParts(
  reference: string,
  invoicePartnerId: string | null,
  context: SaleAccrualContext,
): AccrualParts {
  const extraLines = context.cases.flatMap((row): PostingPrebuiltLine[] => {
    const amount = round(Number(row.amount) || 0);
    if (amount <= 0) return [];
    const shared = {
      amount,
      description:
        `${reference} - Tất toán doanh thu chờ hóa đơn của phiếu ${row.case_code ?? ''}`.trim(),
      invoiceFlag: 1 as const,
      ...(row.partner_id &&
        row.partner_id !== invoicePartnerId && { partnerId: row.partner_id }),
    };
    return [
      { side: 'DEBIT', accountId: context.accountId, ...shared },
      { side: 'CREDIT', accountId: context.receivableId, ...shared },
    ];
  });
  return {
    itemLines: [],
    extraLines,
    warnings: [],
    branchIds: uniqueBranches(context.cases),
  };
}
