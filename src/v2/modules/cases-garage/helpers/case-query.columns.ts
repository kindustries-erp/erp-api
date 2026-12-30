import type {
  TableColumnMap,
  TableSummaryColumn,
} from '@/common/utils/table-query';
import { vnDateSql } from '@/v2/core/platform/base/helpers/vn-time.util';
import {
  AGING_DAYS_SQL,
  COST_SQL,
  CUSTOMER_OUTSTANDING_SQL,
  CUSTOMER_PAID_SQL,
  INSURER_OUTSTANDING_SQL,
  INSURER_PAID_SQL,
  OUTSTANDING_SQL,
  OVER_COLLECTED_SQL,
  OVER_PAID_SQL,
  PAYABLE_SQL,
  PAID_OUT_SQL,
  PAID_SQL,
  PROFIT_SQL,
  REMAINING_PAYABLE_SQL,
  REVENUE_SQL,
  WARNING_COUNT_SQL,
} from './case-query.money';
import {
  DISCOUNT_AMOUNT_SQL,
  PARTS_AMOUNT_SQL,
  PRE_TAX_AMOUNT_SQL,
  SERVICE_AMOUNT_SQL,
} from './case-line-amount.sql';
import { CASE_PERIOD_AT_SQL, RECEIVED_AT_SQL } from './case-list-order';
import { caseStatusNameSql } from './case-status-label.helper';
import {
  PAYABLE_COMMISSION_SQL,
  PAYABLE_OTHER_SQL,
  PAYABLE_OUTSOURCE_SQL,
  PAYABLE_PARTS_SQL,
} from '../legacy-source/legacy-case-payable-breakdown.sql';

const t = (sql: string) => ({ sql, type: 'text' as const });
const n = (sql: string) => ({ sql, type: 'number' as const });
const d = (sql: string) => ({ sql, type: 'date' as const });
/** Cột boolean so khớp như chuỗi 'true'/'false' qua bộ lọc chuẩn. */
const b = (sql: string) => t(`CAST(${sql} AS TEXT)`);
const col = (c: string) => `"c"."${c}"`;

/** Cột của danh sách vụ việc v2 (key camelCase EN). Alias `c` = cases_garage, `cat` = categories_management. */
export const CASE_COLUMNS: TableColumnMap = {
  origin: t(col('origin')),
  caseCode: t(col('case_code')),
  externalId: t(col('external_id')),
  branchExternalId: t(col('branch_external_id')),
  accountKey: t(col('account_key')),
  // Biển số (Số khung) để lọc/tìm kiếm theo cả biển số lẫn số khung.
  licensePlate: t(
    `CASE WHEN NULLIF(TRIM("c"."chassis_number"), '') IS NOT NULL THEN TRIM(COALESCE("c"."license_plate", '')) || ' (' || TRIM("c"."chassis_number") || ')' ELSE TRIM(COALESCE("c"."license_plate", '')) END`,
  ),
  // Hãng xe (Dòng xe) để lọc/tìm kiếm theo cả hãng lẫn dòng xe.
  vehicleInfo: t(
    `CASE WHEN NULLIF(TRIM(COALESCE("c"."vehicle_model_name", "c"."vehicle_model_code")), '') IS NOT NULL THEN TRIM(COALESCE("c"."vehicle_brand_name", "c"."vehicle_brand_code", '')) || ' (' || TRIM(COALESCE("c"."vehicle_model_name", "c"."vehicle_model_code")) || ')' ELSE TRIM(COALESCE("c"."vehicle_brand_name", "c"."vehicle_brand_code", '')) END`,
  ),
  chassisNumber: t(col('chassis_number')),
  vehicleBrandCode: t(col('vehicle_brand_code')),
  vehicleBrandName: t(col('vehicle_brand_name')),
  vehicleModelCode: t(col('vehicle_model_code')),
  vehicleModelName: t(col('vehicle_model_name')),
  manufactureYear: n(col('manufacture_year')),
  customerCode: t(col('customer_code')),
  customerName: t(col('customer_name')),
  voucherCustomerName: t(col('voucher_customer_name')),
  // Mã khách hàng để trong ngoặc đơn; phiếu thiếu cả tên lẫn mã ra chuỗi rỗng, khớp bộ lọc `(Trống)`.
  customer: t(
    `CASE WHEN NULLIF(TRIM("c"."customer_code"), '') IS NOT NULL THEN TRIM(COALESCE("c"."customer_name", '')) || ' (' || TRIM("c"."customer_code") || ')' ELSE TRIM(COALESCE("c"."customer_name", '')) END`,
  ),
  customerSourceName: t(col('customer_source_name')),
  customerSourceCode: t(col('customer_source_code')),
  payerCode: t(col('payer_code')),
  payerName: t(col('payer_name')),
  status: t(col('status')),
  statusName: t(caseStatusNameSql('c')),
  kgaraStatusCode: n(col('kgara_status_code')),
  categoryId: t(col('category_id')),
  categoryCode: t('"cat"."code"'),
  categoryName: t('"cat"."name"'),
  classification: t('COALESCE("cat"."code", "c"."classification")'),
  excludeFromReports: b(col('exclude_from_reports')),
  excludeFromDebt: b(col('exclude_from_debt')),
  issuedAt: d(col('issued_at')),
  receivedAt: d(col('received_at')),
  completedAt: d(col('completed_at')),
  deliveredAt: d(col('delivered_at')),
  caseDate: d(vnDateSql(RECEIVED_AT_SQL)),
  /** Kỳ của phiếu (web: bộ lọc "Kỳ"): Kết thúc theo ngày kết thúc, còn lại theo ngày tiếp nhận. */
  // Giữ timestamptz: bọc thành chuỗi ngày thì `applyDateBounds` bỏ sót ngày đầu khoảng.
  periodDate: d(CASE_PERIOD_AT_SQL),
  createdAt: d(col('created_at')),
  updatedAt: d(col('updated_at')),
  totalAmountWithTax: n(col('total_amount_with_tax')),
  paidAmount: n(PAID_SQL),
  outstandingAmount: n(OUTSTANDING_SQL),
  agingDays: n(AGING_DAYS_SQL),
  paidOutAmount: n(PAID_OUT_SQL),
  remainingPayable: n(REMAINING_PAYABLE_SQL),
  overCollectedAmount: n(OVER_COLLECTED_SQL),
  overPaidAmount: n(OVER_PAID_SQL),
  warningCount: n(`(${WARNING_COUNT_SQL})`),
  revenue: n(REVENUE_SQL),
  cost: n(COST_SQL),
  /** Cột "Tổng phải trả" của web: chi phí trừ HH chung (tạm không vào công nợ). */
  costProgress: n(PAYABLE_SQL),
  /** Tách "Tổng phải trả" theo bút toán KGara: TK 1541, 1542, 1543 và phần còn lại; cộng lại = phải trả. */
  payablePartsAmount: n(PAYABLE_PARTS_SQL),
  payableOutsourceAmount: n(PAYABLE_OUTSOURCE_SQL),
  payableCommissionAmount: n(PAYABLE_COMMISSION_SQL),
  payableOtherAmount: n(PAYABLE_OTHER_SQL),
  profit: n(PROFIT_SQL),
  margin: n(
    `CASE WHEN ${REVENUE_SQL} > 0 THEN ROUND((${PROFIT_SQL} / ${REVENUE_SQL} * 100)::numeric, 1) END`,
  ),
  vatAmount: n(col('vat_amount')),
  /** Bộ cột tiền kiểu KGara: phụ tùng, dịch vụ (trước chiết khấu), chiết khấu, chưa thuế (sau chiết khấu). */
  partsAmount: n(PARTS_AMOUNT_SQL),
  serviceAmount: n(SERVICE_AMOUNT_SQL),
  discountAmount: n(DISCOUNT_AMOUNT_SQL),
  preTaxAmount: n(PRE_TAX_AMOUNT_SQL),
  customerReceivableAmount: n(col('customer_receivable_amount')),
  insurerReceivableAmount: n(col('insurer_receivable_amount')),
  customerPaidAmount: n(CUSTOMER_PAID_SQL),
  insurerPaidAmount: n(INSURER_PAID_SQL),
  customerOutstandingAmount: n(CUSTOMER_OUTSTANDING_SQL),
  insurerOutstandingAmount: n(INSURER_OUTSTANDING_SQL),
  /** "Thuế GTGT" của V1: đã tạo hóa đơn thuế hoặc phiếu có tiền thuế. */
  hasInvoice: t(
    `CASE WHEN "c"."quote_detail" ->> 'hasVatInvoice' = 'true' THEN 'YES' ELSE 'NO' END`,
  ),
  branchName: t(
    '(SELECT bm.name FROM branches_management bm WHERE bm.id = "c"."branch_id")',
  ),
};

/** Cột `summaries` của danh sách (SQL cố định, không lấy từ input). */
export const CASE_SUMMARY_KEYS = [
  'revenue',
  'cost',
  'costProgress',
  'profit',
  'totalAmountWithTax',
  'paidAmount',
  'outstandingAmount',
  'remainingPayable',
  // Còn thu từng bên (ô Còn phải thu tách KH/BH).
  'customerOutstandingAmount',
  'insurerOutstandingAmount',
  // Cột Phải thu KH/BH của web chỉ hiện số phải thu nên dòng tổng cộng số phải thu.
  'customerReceivableAmount',
  'insurerReceivableAmount',
  'partsAmount',
  'serviceAmount',
  'discountAmount',
  'preTaxAmount',
  'vatAmount',
  // Bốn cột tách Tổng phải trả không có dòng tổng: SUM phải mở sổ KGara của mọi phiếu (list ~0,4s → ~3s).
];

/** Số khóa summary tối đa của list vụ việc (bằng số cột có dòng tổng). */
export const CASE_SUMMARY_KEYS_LIMIT = CASE_SUMMARY_KEYS.length;

const s = (c: string) => `"s"."${c}"`;
/** Cột của danh sách hạng mục: alias `s` = case_lines_garage, `c` = cases_garage. */
export const SERVICE_COLUMNS: TableColumnMap = {
  productCode: t(s('product_code')),
  productName: t(s('product_name')),
  description: t(s('description')),
  productTypeCode: t(s('product_type_code')),
  unitName: t(s('unit_name')),
  warehouseCode: t(s('warehouse_code')),
  quantity: n(s('quantity')),
  unitPrice: n(s('unit_price')),
  amountBeforeTax: n(s('amount_before_tax')),
  taxRate: n(s('tax_rate')),
  amountWithTax: n(s('amount_with_tax')),
  laborHours: n(s('labor_hours')),
  serviceAmount: n(s('service_amount')),
  partsAmount: n(s('parts_amount')),
  partsCost: n(s('parts_cost')),
  lineDiscountAmount: n(s('line_discount_amount')),
  surchargeAmount: n(s('surcharge_amount')),
  origin: t(col('origin')),
  caseCode: t(col('case_code')),
  licensePlate: t(col('license_plate')),
  customerName: t(col('customer_name')),
  customerCode: t(col('customer_code')),
  statusName: t(caseStatusNameSql('c')),
  classification: t(col('classification')),
  branchExternalId: t(col('branch_external_id')),
  caseDate: d(vnDateSql('COALESCE("c"."received_at", "c"."issued_at")')),
};

export const SERVICE_SUMMARY_COLUMNS: TableSummaryColumn[] = [
  'quantity',
  'amountBeforeTax',
  'amountWithTax',
  'serviceAmount',
  'partsAmount',
  'partsCost',
  'lineDiscountAmount',
  'surchargeAmount',
].map((key) => ({ key, sql: SERVICE_COLUMNS[key].sql }));
