import { NO_BRANCH_FILTER } from '@/common/utils/branch-ids-filter.util';
import { TableColumnMap, TableFilterPayload } from '@/common/utils/table-query';
import { countedTaxStatusSql } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { INVOICE_AMOUNT } from './invoice-netoff.helper';
import { invoicePurposeGroupSql } from '@/v2/modules/posting-rules-finance/helpers/invoice-purpose-group';
import { journalStatusSql } from '@/v2/modules/journal-entries-finance/helpers/journal-status.sql';

/** Trạng thái ghi sổ lấy từ nhật ký chung V2, không dùng cột `posting_status` của V1. */
const POSTING_STATE_SQL = journalStatusSql('INVOICE', 'e.id');

/**
 * Trạng thái PDF theo file thật: `AVAILABLE` (có file), `FAILED` (tải lỗi), `MISSING` (chưa có).
 * Không dùng `pdf_source` để kết luận có file, vì hóa đơn từ V1 có PDF nhưng cột đó trống.
 */
export const PDF_STATUS_SQL = `(CASE
  WHEN e.pdfFileKey IS NOT NULL OR EXISTS (
    SELECT 1 FROM file_attachments fp
    WHERE fp.owner_type = 'INVOICE' AND fp.owner_id = e.id AND fp.is_deleted = false
      AND (fp.mime_type = 'application/pdf' OR fp.file_name ILIKE '%.pdf')
  ) THEN 'AVAILABLE'
  WHEN e.pdfSource = 'failed' THEN 'FAILED'
  ELSE 'MISSING' END)`;

/** Tiền hàng trước chiết khấu: tiền trước thuế đang lưu đã trừ sẵn chiết khấu. */
export const GROSS_AMOUNT_SQL =
  '(COALESCE(e.preVatAmount, 0) + COALESCE(e.discountAmount, 0))';

/** Thuế suất theo phần trăm: dữ liệu lưu lẫn dạng 0.08 và 8, màn hình lọc theo 8. */
export const VAT_PERCENT_SQL =
  '(CASE WHEN e.vatRate > 0 AND e.vatRate < 1 THEN e.vatRate * 100 ELSE e.vatRate END)';

/**
 * Cột lọc, sắp xếp và tổng (whitelist, không nhận biểu thức từ client).
 * `partner` và `taxCode` đổi theo chiều: IN lấy người bán, OUT lấy người mua.
 * Khách cá nhân không có tên đơn vị, nên `partner` của OUT lấy tên người mua cá nhân.
 */
export const INVOICE_TABLE_COLUMNS: TableColumnMap = {
  createdAt: { sql: 'e.createdAt', type: 'date' },
  created_at: { sql: 'e.createdAt', type: 'date' },
  invoiceNo: { sql: 'e.invoiceNo', type: 'text' },
  invoice_no: { sql: 'e.invoiceNo', type: 'text' },
  serialNo: { sql: 'e.serialNo', type: 'text' },
  serial_no: { sql: 'e.serialNo', type: 'text' },
  invoiceDate: { sql: 'e.invoiceDate', type: 'date' },
  invoice_date: { sql: 'e.invoiceDate', type: 'date' },
  /** Cột Kỳ của bảng V2 (lọc trọn tháng), cùng ngày với `invoiceDate`. */
  periodDate: { sql: 'e.invoiceDate', type: 'date' },
  direction: { sql: 'e.direction', type: 'text' },
  status: { sql: 'e.status', type: 'text' },
  sellerName: { sql: 'e.sellerName', type: 'text' },
  seller_name: { sql: 'e.sellerName', type: 'text' },
  sellerTaxCode: { sql: 'e.sellerTaxCode', type: 'text' },
  seller_tax_code: { sql: 'e.sellerTaxCode', type: 'text' },
  buyerName: { sql: 'e.buyerName', type: 'text' },
  buyer_name: { sql: 'e.buyerName', type: 'text' },
  buyerTaxCode: { sql: 'e.buyerTaxCode', type: 'text' },
  buyer_tax_code: { sql: 'e.buyerTaxCode', type: 'text' },
  partner: {
    sql: "CASE WHEN e.direction = 'OUT' THEN COALESCE(NULLIF(TRIM(e.buyerName), ''), e.buyerPersonalName) ELSE e.sellerName END",
    type: 'text',
  },
  taxCode: {
    sql: "CASE WHEN e.direction = 'OUT' THEN e.buyerTaxCode ELSE e.sellerTaxCode END",
    type: 'text',
  },
  description: { sql: 'e.description', type: 'text' },
  category: {
    sql: '(SELECT cm.name FROM categories_management cm WHERE cm.id = e.categoryId)',
    type: 'text',
  },
  /** Phân loại suy từ tài khoản của mục đích (`category`). */
  categoryGroup: {
    sql: invoicePurposeGroupSql('e.categoryId', 'e.direction'),
    type: 'text',
  },
  invoiceType: { sql: 'e.invoiceType', type: 'text' },
  invoice_type: { sql: 'e.invoiceType', type: 'text' },
  invoiceCategory: { sql: 'e.invoiceCategory', type: 'text' },
  invoice_category: { sql: 'e.invoiceCategory', type: 'text' },
  grossAmount: { sql: GROSS_AMOUNT_SQL, type: 'number' },
  preVatAmount: { sql: 'e.preVatAmount', type: 'number' },
  pre_vat_amount: { sql: 'e.preVatAmount', type: 'number' },
  vatRate: { sql: VAT_PERCENT_SQL, type: 'number' },
  vat_rate: { sql: VAT_PERCENT_SQL, type: 'number' },
  vatAmount: { sql: 'e.vatAmount', type: 'number' },
  vat_amount: { sql: 'e.vatAmount', type: 'number' },
  discountAmount: { sql: 'e.discountAmount', type: 'number' },
  discount_amount: { sql: 'e.discountAmount', type: 'number' },
  totalAmount: { sql: 'e.totalAmount', type: 'number' },
  total_amount: { sql: 'e.totalAmount', type: 'number' },
  adjustmentAmount: { sql: INVOICE_AMOUNT.adjustment, type: 'number' },
  effectiveAmount: { sql: INVOICE_AMOUNT.effective, type: 'number' },
  netOffAmount: { sql: INVOICE_AMOUNT.paid, type: 'number' },
  remainingAmount: { sql: INVOICE_AMOUNT.remaining, type: 'number' },
  overpaidAmount: { sql: INVOICE_AMOUNT.overpaid, type: 'number' },
  taxInvoiceStatus: { sql: 'e.taxInvoiceStatus', type: 'number' },
  taxProcessStatus: { sql: 'e.taxProcessStatus', type: 'number' },
  postingStatus: { sql: POSTING_STATE_SQL, type: 'text' },
  // Alias theo key cột của bảng V2 (`posting`, `note`)
  posting: { sql: POSTING_STATE_SQL, type: 'text' },
  note: { sql: 'e.notes', type: 'text' },
  settlementOrder: { sql: 'e.settlementOrder', type: 'text' },
  licensePlate: { sql: 'e.licensePlate', type: 'text' },
  // Cột PDF gốc: V1 web gửi khóa pdfSource, bảng V2 gửi originalPdf
  pdfSource: { sql: 'e.pdfSource', type: 'text' },
  originalPdf: { sql: 'e.pdfSource', type: 'text' },
  pdfStatus: { sql: PDF_STATUS_SQL, type: 'text' },
  notes: { sql: 'e.notes', type: 'text' },
};

const COUNTED_SQL = countedTaxStatusSql('e.taxInvoiceStatus');
const counted = (sql: string) => `CASE WHEN ${COUNTED_SQL} THEN ${sql} END`;

/**
 * Cột số được cộng vào `summaries` (tổng toàn bộ dòng khớp bộ lọc, trước khi phân trang).
 * Hóa đơn bị thay thế hoặc bị hủy không được cộng.
 */
export const INVOICE_SUMMARY_COLUMNS: { key: string; sql: string }[] = [
  { key: 'grossAmount', sql: counted(GROSS_AMOUNT_SQL) },
  { key: 'preVatAmount', sql: counted('e.preVatAmount') },
  { key: 'vatRate', sql: counted('e.vatRate') },
  { key: 'vatAmount', sql: counted('e.vatAmount') },
  { key: 'discountAmount', sql: counted('e.discountAmount') },
  { key: 'totalAmount', sql: counted('e.totalAmount') },
  { key: 'adjustmentAmount', sql: counted(INVOICE_AMOUNT.adjustment) },
  { key: 'effectiveAmount', sql: counted(INVOICE_AMOUNT.effective) },
  { key: 'netOffAmount', sql: counted(INVOICE_AMOUNT.paid) },
  { key: 'remainingAmount', sql: counted(INVOICE_AMOUNT.remaining) },
  { key: 'overpaidAmount', sql: counted(INVOICE_AMOUNT.overpaid) },
];

/** Số hóa đơn và số tiền đã loại khỏi dòng tổng. */
export const INVOICE_EXCLUDED_COLUMNS: { key: string; sql: string }[] = [
  { key: 'count', sql: `CASE WHEN ${COUNTED_SQL} THEN 0 ELSE 1 END` },
  {
    key: 'totalAmount',
    sql: `CASE WHEN ${COUNTED_SQL} THEN 0 ELSE e.totalAmount END`,
  },
];

/** Cột dùng cho ô tìm kiếm chung (ILIKE, nhiều từ khóa cách nhau bằng dấu `;`). */
export const INVOICE_SEARCH_COLUMNS: string[] = [
  'e.invoiceNo',
  'e.serialNo',
  // Cột ngày phải đổi ra chữ, không thì lower(date) làm cả ô tìm kiếm lỗi
  "to_char(e.invoiceDate, 'DD/MM/YYYY')",
  'e.direction',
  'e.status',
  'e.sellerName',
  'e.sellerTaxCode',
  'e.buyerName',
  'e.buyerTaxCode',
  'e.buyerPersonalName',
  'e.description',
  'e.invoiceType',
  'e.invoiceCategory',
  'e.notes',
];

const BRANCH_FILTER_KEYS = ['branchIds', 'branch_ids', 'branchId', 'branch_id'];
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tách giá trị lọc chi nhánh (mảng UUID hoặc `__BLANK__`), bỏ giá trị không hợp lệ. */
export function takeInvoiceBranchFilter(payload: TableFilterPayload): {
  payload: TableFilterPayload;
  branchValues: string[];
} {
  const columnFilters = { ...(payload.columnFilters ?? {}) };
  const branchValues: string[] = [];
  for (const key of BRANCH_FILTER_KEYS) {
    const values = columnFilters[key];
    if (Array.isArray(values)) {
      branchValues.push(
        ...values.filter(
          (v) => v === NO_BRANCH_FILTER || UUID_PATTERN.test(String(v)),
        ),
      );
    }
    delete columnFilters[key];
  }
  return {
    payload: { ...payload, columnFilters },
    branchValues: [...new Set(branchValues)],
  };
}
