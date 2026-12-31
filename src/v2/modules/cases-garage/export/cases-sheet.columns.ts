import type { CaseExportRow } from './case-export.types';
import {
  classificationLabel,
  excelDate,
  statusLabel,
  text,
} from './case-export.format';
import { type ExcelColumn, money } from './excel-table';

type Column = ExcelColumn<CaseExportRow>;

const plain = (
  key: string,
  header: string,
  width: number,
  value: Column['value'],
  align: Column['align'] = 'left',
): Column => ({ key, header, width, align, value });

const date = (
  key: string,
  header: string,
  value: (r: CaseExportRow) => Date | null,
  withTime = false,
): Column => ({
  key,
  header,
  width: 18,
  align: 'center',
  numFmt: withTime ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy',
  value,
});

const percent = (v: number | null) => (v === null ? null : v / 100);

/** Cột mặc định của sheet bảng kê, theo thứ tự xuất. Số tiền lấy nguyên từ danh sách v2. */
export const CASE_SHEET_DEFAULT_COLUMNS: Column[] = [
  plain('index', 'STT', 8, (_r, i) => i + 1, 'center'),
  plain('caseCode', 'Số phiếu', 18, (r) => text(r.item.caseCode)),
  plain(
    'licensePlate',
    'Biển số xe',
    14,
    (r) => text(r.item.licensePlate),
    'center',
  ),
  plain('customerCode', 'Mã KH', 16, (r) => text(r.item.customerCode)),
  plain(
    'accountKey',
    'Tài khoản KGara',
    14,
    (r) => text(r.item.accountKey),
    'center',
  ),
  plain('customerName', 'Tên khách hàng', 32, (r) => text(r.item.customerName)),
  plain('voucherCustomerName', 'Tên trên phiếu', 28, (r) =>
    text(r.item.voucherCustomerName),
  ),
  plain('statusName', 'Trạng thái', 18, (r) => statusLabel(r.item), 'center'),
  plain(
    'classification',
    'Phân loại',
    20,
    (r) => classificationLabel(r.item),
    'center',
  ),
  date('receivedAt', 'Ngày tiếp nhận', (r) =>
    excelDate(r.item.receivedAt ?? r.item.issuedAt),
  ),
  date('completedAt', 'Ngày hoàn thành', (r) => excelDate(r.item.completedAt)),
  money(
    'insurerReceivableAmount',
    'Phải thu BH (VNĐ)',
    (r) => r.item.insurerReceivableAmount,
  ),
  money(
    'customerReceivableAmount',
    'Phải thu KH (VNĐ)',
    (r) => r.item.customerReceivableAmount,
  ),
  money(
    'insurerPaidAmount',
    'BH đã thu (VNĐ)',
    (r) => r.item.insurerPaidAmount,
  ),
  money(
    'insurerOutstandingAmount',
    'BH còn lại (VNĐ)',
    (r) => r.item.insurerOutstandingAmount,
  ),
  money(
    'customerPaidAmount',
    'KH đã thu (VNĐ)',
    (r) => r.item.customerPaidAmount,
  ),
  money(
    'customerOutstandingAmount',
    'KH còn lại (VNĐ)',
    (r) => r.item.customerOutstandingAmount,
  ),
  // BH + KH + cột này = Phải thu.
  money(
    'unassignedCommissionAmount',
    'Nội bộ thanh toán chưa phân bên (VNĐ)',
    (r) => r.item.unassignedCommissionAmount,
    28,
  ),
  money(
    'totalAmountWithTax',
    'Phải thu (VNĐ)',
    (r) => r.item.totalAmountWithTax,
    22,
  ),
  money('paidAmount', 'Đã thu (VNĐ)', (r) => r.item.paidAmount),
  money(
    'outstandingAmount',
    'Còn lại phải thu (VNĐ)',
    (r) => r.item.outstandingAmount,
    22,
  ),
  money(
    'overCollectedAmount',
    'Thu dư (VNĐ)',
    (r) => r.item.overCollectedAmount,
  ),
  plain('receiptNote', 'Ghi chú thu', 26, (r) => r.extra.sourceNote ?? ''),
  money('costParts', 'Chi phí phụ tùng (VNĐ)', (r) => r.costSplit.parts, 22),
  money(
    'costOutsource',
    'Chi phí thuê ngoài (VNĐ)',
    (r) => r.costSplit.outsource,
    22,
  ),
  money(
    'costBrokerCommission',
    'HH môi giới (VNĐ)',
    (r) => r.costSplit.brokerCommission,
    22,
  ),
  money(
    'costAssessorCommission',
    'HH giám định viên (VNĐ)',
    (r) => r.costSplit.assessorCommission,
    22,
  ),
  money(
    'costCommission',
    'HH chưa tách theo sổ (VNĐ)',
    (r) => r.costSplit.commission,
    24,
  ),
  money(
    'costGeneralCommission',
    'Nội bộ thanh toán, không vào phải trả (VNĐ)',
    (r) => r.costSplit.generalCommission,
    32,
  ),
  money('costOther', 'Chi phí khác (VNĐ)', (r) => r.costSplit.other),
  money(
    'costUnreconciled',
    'Chênh lệch sổ (VNĐ)',
    (r) => r.costSplit.unreconciled,
  ),
  money('payableAmount', 'Phải trả (VNĐ)', (r) => r.item.payableAmount, 22),
  money('paidOutAmount', 'Đã trả (VNĐ)', (r) => r.item.paidOutAmount),
  money(
    'remainingPayable',
    'Còn lại phải trả (VNĐ)',
    (r) => r.item.remainingPayable,
    22,
  ),
  money('overPaidAmount', 'Chi dư (VNĐ)', (r) => r.item.overPaidAmount),
  // Cột để trống cho người dùng ghi tay, như file V1.
  plain('paymentNote', 'Ghi chú trả', 26, () => ''),
  money('vatAmount', 'Thuế GTGT (VNĐ)', (r) => r.item.vatAmount),
  money('revenue', 'Doanh thu (VNĐ)', (r) => r.item.revenue),
  money('cost', 'Chi phí / Giá vốn (VNĐ)', (r) => r.item.cost, 22),
  money('profit', 'Lợi nhuận gộp (VNĐ)', (r) => r.item.profit, 22),
  {
    key: 'margin',
    header: 'Biên LN (%)',
    width: 14,
    align: 'right',
    numFmt: '0.0%',
    value: (r) => percent(r.item.margin),
  },
  plain(
    'linkedInvoices',
    'Hóa đơn VAT liên kết',
    25,
    (r) => text(r.extra.invoiceNos),
    'center',
  ),
  plain('branchName', 'Chi nhánh', 22, (r) => text(r.item.branchName)),
  money('expectedIn', 'Dự thu (VNĐ)', (r) => r.extra.expectedIn),
  money('plannedOut', 'Dự chi (VNĐ)', (r) => r.extra.plannedOut),
];

const exclusionRules = (r: CaseExportRow): string =>
  [
    r.item.excludeFromReports ? 'Loại khỏi báo cáo' : null,
    r.item.excludeFromDebt ? 'Loại khỏi công nợ' : null,
  ]
    .filter(Boolean)
    .join('; ') || '—';

/** Cột chỉ xuất khi người dùng chọn. */
export const CASE_SHEET_OPTIONAL_COLUMNS: Column[] = [
  plain('exclusionRules', 'Quy tắc loại trừ', 26, exclusionRules),
  plain('chassisNumber', 'Số khung', 20, (r) => text(r.item.chassisNumber)),
  plain('vehicleBrand', 'Hãng xe', 16, (r) =>
    text(r.item.vehicleBrandName ?? r.item.vehicleBrandCode),
  ),
  plain('vehicleModel', 'Dòng xe', 18, (r) =>
    text(r.item.vehicleModelName ?? r.item.vehicleModelCode),
  ),
  {
    key: 'manufactureYear',
    header: 'Năm SX',
    width: 10,
    align: 'center',
    numFmt: '0',
    value: (r) => r.item.manufactureYear,
  },
  plain('payerName', 'Đối tượng thanh toán', 28, (r) =>
    text(r.item.payerName ?? r.item.payerCode),
  ),
  date('createdAt', 'Ngày tạo', (r) => excelDate(r.item.createdAt, true), true),
  date(
    'updatedAt',
    'Ngày cập nhật',
    (r) => excelDate(r.item.updatedAt, true),
    true,
  ),
  date(
    'dataAsOf',
    'Dữ liệu lúc',
    (r) => excelDate(r.extra.dataAsOf, true),
    true,
  ),
];

const ALL_COLUMNS = [
  ...CASE_SHEET_DEFAULT_COLUMNS,
  ...CASE_SHEET_OPTIONAL_COLUMNS,
];

/** Khóa hợp lệ của `selectedColumns`. */
export const CASE_SHEET_COLUMN_KEYS = ALL_COLUMNS.map((c) => c.key);

/** Giữ thứ tự gốc; không chọn gì (hoặc không khớp khóa nào) thì là bộ mặc định. */
export function resolveCaseSheetColumns(selected?: string[]): Column[] {
  const picked = new Set(selected ?? []);
  const columns = ALL_COLUMNS.filter((c) => picked.has(c.key));
  return columns.length ? columns : CASE_SHEET_DEFAULT_COLUMNS;
}
