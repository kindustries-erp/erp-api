import {
  accountsOfRow,
  type ItemAccountRow,
} from './stock-ledger-lines.helper';
import {
  invoiceOffsetParts,
  type InvoiceOffsetContext,
} from './invoice-offset.mapper';
import {
  purchaseAccrualParts,
  type PurchaseAccrualContext,
  saleAccrualParts,
  type SaleAccrualContext,
} from './pending-invoice-accrual';
import type {
  PostingDirection,
  PostingInvoiceFlag,
  PostingPinnedDimension,
  PostingSettlement,
  PostingSource,
} from '@/v2/core/flows/posting';

export interface InvoiceSourceRow {
  id: string;
  direction: PostingDirection;
  invoice_no: string;
  serial_no: string | null;
  invoice_date: string;
  description: string | null;
  seller_name: string | null;
  buyer_name: string | null;
  partner_id?: string | null;
  total_amount: string | number;
  pre_vat_amount: string | number | null;
  vat_amount: string | number | null;
  branch_ids: string[] | null;
  branch_id: string | null;
  category_code: string | null;
}

export interface InvoiceItemRow extends ItemAccountRow {
  invoice_id: string;
  /** Liên kết dòng hóa đơn; dùng để trừ phần vượt giá trị phiếu nhập được bù. */
  link_id?: string;
  item_code?: string | null;
  qty?: string | number | null;
  amount: string | number | null;
}

/** Phần đã ghi chi phí lúc xác nhận nhận hàng (không qua kho) của đơn mua gắn hóa đơn này. */
export interface InvoiceAcceptedRow extends ItemAccountRow {
  invoice_id: string;
  amount: string | number | null;
  branch_id: string | null;
}

export interface InvoiceAcceptedContext {
  rows: InvoiceAcceptedRow[];
  payableId: string;
}

/** Tất toán TK treo chờ hóa đơn: `purchase` cho hóa đơn mua, `sale` cho hóa đơn bán. */
export interface InvoiceAccrualContext {
  purchase?: PurchaseAccrualContext;
  sale?: SaleAccrualContext;
}

export interface CashflowSourceRow {
  id: string;
  source_type: 'BANK' | 'CASH';
  voucher_type: 'RECEIPT' | 'PAYMENT';
  voucher_code: string;
  trans_date: string;
  document_date: string | null;
  amount: string | number;
  note: string | null;
  description: string | null;
  reference_number: string | null;
  correspondent_name: string | null;
  partner_name: string | null;
  partner_id?: string | null;
  classification: string | null;
  purpose: string | null;
  money_account_id: string | null;
  /** Chi nhánh của sổ quỹ / TK ngân hàng; null khi dòng tiền không gắn danh mục. */
  money_branch_id?: string | null;
  /** Cờ hóa đơn của vế tiền theo Loại sổ (0 Sổ quản trị, 1 Sổ tài chính). */
  money_invoice_flag?: number | null;
  branch_ids: string[] | null;
  branch_id: string | null;
  /** `null`: phiếu chưa chọn có hay không hóa đơn. */
  has_invoice?: boolean | null;
  /** `HAS` có HĐ, `NONE` không HĐ, `PENDING` chưa có HĐ (sẽ có); `null` chưa khai. */
  invoice_status?: string | null;
}

const branchesOf = (row: {
  branch_ids: string[] | null;
  branch_id: string | null;
}): string[] =>
  row.branch_ids?.length
    ? row.branch_ids
    : row.branch_id
      ? [row.branch_id]
      : [];

export const invoiceRefOf = (row: {
  invoice_no: string;
  serial_no: string | null;
}): string =>
  row.serial_no ? `${row.invoice_no}-${row.serial_no}` : row.invoice_no;

/**
 * Hóa đơn → nguồn hạch toán. Có dòng đã ghép mã hàng garage (`items`): tiền hàng theo tài khoản của mã hàng
 * (mua: hàng tồn kho, bán: doanh thu), chi nhánh trống thì lấy chi nhánh garage. Hóa đơn mua gắn chi nhánh
 * khác thì giữ nguyên và cảnh báo để kế toán sửa trên hóa đơn.
 *
 * Hóa đơn mua gắn đơn mua đã xác nhận nhận hàng (`accepted`): chi phí đã ghi ở sổ không hóa đơn lúc nhận,
 * nên bút toán hóa đơn ghi chi phí và thuế vào sổ có hóa đơn như thường rồi ghi thêm vế đảo phần đã nhận
 * ở sổ không hóa đơn (Có chi phí / Nợ 331). Tổng chi phí hai sổ bằng đúng tiền trước thuế của hóa đơn.
 *
 * Hóa đơn mua có dòng thay thế bù phiếu nhập không hóa đơn (`offsets`): cùng cách, đảo hàng tồn kho và
 * 331 đã ghi lúc nhập ở sổ không hóa đơn; tiền dòng hóa đơn vượt giá trị phiếu nhập theo quy tắc hóa đơn.
 *
 * `accrual`: hàng mua đã ghi tăng hàng tồn lúc nhập kho và treo 335, nên dòng đã ghép mã ghi Nợ 335 thay cho hàng
 * tồn; hóa đơn bán ghi thêm Nợ 3387 / Có 131 đúng số phiếu dịch vụ đã treo.
 */
export function toInvoiceSource(
  row: InvoiceSourceRow,
  items: InvoiceItemRow[] = [],
  garageBranchId: string | null = null,
  accepted?: InvoiceAcceptedContext,
  offsets?: InvoiceOffsetContext,
  accrual?: InvoiceAccrualContext,
): PostingSource {
  const reference = invoiceRefOf(row);
  const own = branchesOf(row);
  const taken = row.direction === 'IN' ? (accepted?.rows ?? []) : [];
  const offset = invoiceOffsetParts(
    reference,
    row.partner_id ?? null,
    row.direction === 'IN' ? offsets : undefined,
  );
  const purchase = row.direction === 'IN' ? accrual?.purchase : undefined;
  const sale = row.direction === 'OUT' ? accrual?.sale : undefined;
  const pending = purchase
    ? purchaseAccrualParts(
        items.map((item) => ({
          linkId: item.link_id,
          cogsAccountId: accountsOfRow(item).cogsAccountId,
          itemCode: item.item_code ?? null,
          qty: Number(item.qty) || 0,
          amount: Number(item.amount) || 0,
          inventoryAccountId: accountsOfRow(item).inventoryAccountId,
          offsetAmount:
            (item.link_id && offset.coveredByLink.get(item.link_id)) || 0,
          offsetExcess:
            (item.link_id && offset.excessByLink.get(item.link_id)) || 0,
        })),
        { ...purchase, invoicePartnerId: row.partner_id ?? null },
      )
    : sale
      ? saleAccrualParts(reference, row.partner_id ?? null, sale)
      : null;
  // Chi nhánh đã ghi treo thắng chi nhánh garage mặc định, để TK treo tất toán đúng tài khoản con.
  const garage = items.length > 0 ? garageBranchId : null;
  const fallback = pending?.branchIds.length
    ? pending.branchIds.slice(0, 1)
    : garage
      ? [garage]
      : null;
  const orderBranches = [
    ...new Set([
      ...(pending?.branchIds ?? []),
      ...taken.map((r) => r.branch_id).filter((id) => !!id),
      ...offset.branchIds,
    ]),
  ] as string[];
  // Hàng của một hóa đơn nằm ở nhiều chi nhánh: bút toán chỉ mang một chi nhánh nên kế toán phải tách tay.
  const mismatch =
    (pending?.branchIds.length ?? 0) > 1 ||
    (own.length > 0 &&
      ((row.direction === 'IN' &&
        !pending?.branchIds.length &&
        !!garage &&
        !own.includes(garage)) ||
        orderBranches.some((id) => !own.includes(id))));
  const acceptedLines = taken.map((r) => ({
    accountId: accountsOfRow(r).cogsAccountId,
    amount: Number(r.amount) || 0,
  }));
  const acceptedTotal = acceptedLines.reduce((sum, l) => sum + l.amount, 0);
  const itemLines = [
    ...acceptedLines,
    ...(purchase
      ? pending!.itemLines
      : items.map((item) => ({
          accountId:
            accountsOfRow(item)[
              row.direction === 'IN' ? 'inventoryAccountId' : 'revenueAccountId'
            ],
          amount: Math.max(
            0,
            (Number(item.amount) || 0) -
              ((item.link_id && offset.excessByLink.get(item.link_id)) || 0),
          ),
        }))),
  ];
  const acceptedExtra =
    acceptedTotal > 0
      ? [
          ...acceptedLines.map((l) => ({
            side: 'CREDIT' as const,
            accountId: l.accountId,
            amount: l.amount,
            description: `${reference} - Chuyển chi phí đã nhận hàng sang sổ có hóa đơn`,
            invoiceFlag: 0 as const,
          })),
          {
            side: 'DEBIT' as const,
            accountId: accepted!.payableId,
            amount: acceptedTotal,
            description: `${reference} - Chuyển phải trả đã ghi lúc nhận hàng sang sổ có hóa đơn`,
            invoiceFlag: 0 as const,
          },
        ]
      : [];
  const extraLines = [
    ...acceptedExtra,
    ...offset.extraLines,
    ...(pending?.extraLines ?? []),
  ];
  const warnings = [
    ...(mismatch ? ['BRANCH_MISMATCH' as const] : []),
    ...offset.warnings,
    ...(pending?.warnings ?? []),
  ];
  return {
    sourceType: 'INVOICE',
    sourceId: row.id,
    scope: 'INVOICE',
    direction: row.direction,
    classificationCode: row.category_code,
    total: Number(row.total_amount) || 0,
    preVat: Number(row.pre_vat_amount) || 0,
    vat: Number(row.vat_amount) || 0,
    moneyAccountId: null,
    settlements: [],
    date: row.invoice_date,
    documentDate: row.invoice_date,
    description: `${reference}_${row.description || `Hạch toán hóa đơn ${row.invoice_no}`}`,
    subjectName:
      (row.direction === 'IN' ? row.seller_name : row.buyer_name)?.trim() ||
      null,
    partnerId: row.partner_id ?? null,
    reference,
    branchIds: own.length ? own : (fallback ?? orderBranches.slice(0, 1)),
    ...(itemLines.length > 0 && { itemLines }),
    ...(extraLines.length > 0 && { extraLines }),
    ...(warnings.length > 0 && { warnings }),
    ...(offset.bookTransferAccountId && {
      bookTransferAccountId: offset.bookTransferAccountId,
    }),
    // Phân hệ hóa đơn: luôn là giao dịch có hóa đơn.
    invoiceFlag: 1,
  };
}

export function toCashflowSource(
  row: CashflowSourceRow,
  settlements: PostingSettlement[],
): PostingSource {
  const amount = Number(row.amount) || 0;
  return {
    sourceType: row.source_type,
    sourceId: row.id,
    scope: 'CASHFLOW',
    direction: row.voucher_type === 'RECEIPT' ? 'IN' : 'OUT',
    classificationCode:
      row.classification && row.purpose
        ? `${row.classification}:${row.purpose}`
        : null,
    total: amount,
    preVat: amount,
    vat: 0,
    moneyAccountId: row.money_account_id,
    settlements,
    date: row.trans_date,
    documentDate: row.document_date,
    description:
      row.note || row.description || row.reference_number || row.voucher_code,
    subjectName: row.correspondent_name || row.partner_name || null,
    partnerId: row.partner_id ?? null,
    reference: row.reference_number || row.voucher_code,
    branchIds: branchesOf(row),
    invoiceFlag: remainderFlagOf(row),
    pinnedDimensions: moneyPinOf(row),
  };
}

/**
 * Cờ hóa đơn của phần chưa cấn (vế đối ứng theo quy tắc). Phần đã cấn theo chứng từ đích (`settlements`),
 * vế tiền theo Loại sổ (`pinnedDimensions`).
 * Chưa có HĐ (`PENDING`) ghi như có HĐ: trả trước NCC / khách trả trước vào 331/131 sổ tài chính.
 * Chưa khai thì theo Loại sổ của TK tiền.
 */
function remainderFlagOf(row: CashflowSourceRow): PostingInvoiceFlag | null {
  if (row.invoice_status === 'HAS' || row.invoice_status === 'PENDING') {
    return 1;
  }
  if (row.invoice_status === 'NONE') return 0;
  if (row.has_invoice != null) return row.has_invoice ? 1 : 0;
  if (row.money_invoice_flag == null) return null;
  return Number(row.money_invoice_flag) === 0 ? 0 : 1;
}

/** Vế tiền ghim vào chi nhánh và Loại sổ của danh mục; không có danh mục thì theo chứng từ như cũ. */
function moneyPinOf(row: CashflowSourceRow): PostingPinnedDimension[] {
  if (!row.money_account_id || !row.money_branch_id) return [];
  if (row.money_invoice_flag == null) return [];
  return [
    {
      accountId: row.money_account_id,
      branchId: row.money_branch_id,
      invoiceFlag: Number(row.money_invoice_flag) === 0 ? 0 : 1,
    },
  ];
}
