import { getExcelColumnLetter } from '@/v2/modules/cases-garage/export/excel/excel-layout.helper';

/** Các sheet đối soát mới, theo thứ tự trong file. */
export const WORK_SHEETS = {
  work: 'Đối soát',
  info: 'Thông tin phiếu',
  cash: 'Thu chi',
  out: 'HĐ đầu ra',
  in: 'HĐ đầu vào',
  bank: 'Sao kê',
} as const;
export type WorkSheetKey = keyof typeof WORK_SHEETS;

/** Hàng 1 và 2 tổng, hàng 3 tiêu đề, dữ liệu từ hàng 4. */
export const WORK_HEADER_ROW = 3;
export const WORK_FIRST_ROW = 4;
/** Hàng trống có sẵn công thức ở cuối sheet Đối soát. */
export const WORK_SPARE_ROWS = 200;

export type WorkColumnFormat = 'money' | 'percent' | 'date' | 'int' | 'text';
/** Màu cột: tổng (cam nhạt), công thức (xám rất nhạt), ô điền (vàng nhạt). */
export type WorkColumnTone = 'total' | 'calc' | 'fill';

export interface WorkColumn {
  key: string;
  header: string;
  width: number;
  format: WorkColumnFormat;
  tone?: WorkColumnTone;
  /** Có ở hàng tổng. */
  sum?: boolean;
  hidden?: boolean;
}

type Options = Pick<WorkColumn, 'tone' | 'sum' | 'hidden'>;
const column =
  (format: WorkColumnFormat) =>
  (
    key: string,
    header: string,
    width: number,
    options: Options = {},
  ): WorkColumn => ({ key, header, width, format, ...options });
const text = column('text');
const money = column('money');
const date = column('date');
const int = column('int');
const percent = column('percent');

const CALC: Options = { tone: 'calc' };
const CALC_SUM: Options = { tone: 'calc', sum: true };
const FILL: Options = { tone: 'fill' };
const TOTAL: Options = { tone: 'total', sum: true };
const SUM: Options = { sum: true };
const HIDDEN: Options = { hidden: true };

const usage = (): WorkColumn[] => [
  money('counted', 'Tiền được tính', 16, CALC_SUM),
  money('used', 'Đã dùng', 16, CALC_SUM),
  money('left', 'Còn lại', 16, CALC_SUM),
  text('usedBy', 'Đang dùng ở', 20, CALC),
];

const invoiceColumns = (): WorkColumn[] => [
  text('code', 'Mã hóa đơn', 24),
  date('date', 'Ngày HĐ', 12),
  text('party', 'Đối tượng', 30),
  text('taxCode', 'MST đối tượng', 16),
  money('preTax', 'Tiền trước thuế', 16, SUM),
  percent('vatRate', 'Thuế suất', 10),
  money('vatAdjust', 'Điều chỉnh thuế', 14),
  money('vat', 'Tiền thuế', 16, CALC_SUM),
  money('total', 'Tổng tiền', 16, TOTAL),
  money('adjustment', 'Tiền điều chỉnh', 16, SUM),
  text('state', 'Tình trạng', 20),
  ...usage(),
];

export const WORK_COLUMNS: Record<WorkSheetKey, WorkColumn[]> = {
  work: [
    int('stt', 'STT', 6, CALC),
    text('caseCode', 'Mã PDV', 18, FILL),
    text('category', 'Hạng mục', 18, FILL),
    text('party', 'Đối tượng', 28, FILL),
    text('verdict', 'Kết luận', 32, CALC),
    text('plate', 'Biển số', 13, CALC),
    text('issues', 'Có xuất HĐ', 11, CALC),
    money('amount', 'Phải thu / phải trả', 17, SUM),
    text('voucherCode', 'Mã thu chi', 20, FILL),
    date('newDate', 'Ngày (phiếu mới)', 14, FILL),
    money('newAmount', 'Số tiền (phiếu mới)', 16, FILL),
    text('newMethod', 'Phương thức (phiếu mới)', 18, FILL),
    money('cash', 'Tiền thu chi', 16, CALC_SUM),
    text('method', 'Phương thức', 16, CALC),
    text('statementCode', 'Mã sao kê', 24, FILL),
    money('statement', 'Tiền sao kê', 16, CALC_SUM),
    text('invoiceCode', 'Mã hóa đơn', 24, FILL),
    money('invoice', 'Tiền hóa đơn', 16, CALC_SUM),
    money('paid', 'Đã thu / đã trả', 16, CALC_SUM),
    money('left', 'Còn lại', 16, CALC_SUM),
    money('noStatement', 'Thiếu sao kê', 16, CALC_SUM),
    money('noInvoice', 'Thiếu hóa đơn', 16, CALC_SUM),
    text('upload', 'Khi tải lên', 26, CALC),
    text('note', 'Ghi chú', 36, FILL),
    money('voucherShare', 'Phần thu chi', 14, HIDDEN),
    money('invoiceShare', 'Phần hóa đơn', 14, HIDDEN),
    text('rowKey', 'Khóa dòng', 10, HIDDEN),
  ],
  info: [
    int('stt', 'STT', 6),
    text('caseCode', 'Mã PDV', 18),
    text('plate', 'Biển số', 13),
    text('customer', 'Khách hàng', 28),
    text('payer', 'Bên thanh toán', 24),
    text('model', 'Dòng xe', 20),
    text('chassis', 'Số khung', 22),
    text('classification', 'Phân loại', 16),
    text('status', 'Trạng thái', 14),
    date('caseDate', 'Ngày tiếp nhận', 13),
    date('completedDate', 'Ngày hoàn thành', 13),
    text('issues', 'Có xuất HĐ', 11),
    int('aging', 'Tuổi nợ (ngày)', 10),
    money('service', 'Tiền công', 16, SUM),
    money('parts', 'Tiền phụ tùng', 16, SUM),
    money('discount', 'Giảm giá, chênh lệch', 16, SUM),
    money('preTax', 'Doanh thu trước thuế', 17, TOTAL),
    percent('vatRate', 'Thuế suất', 10),
    money('vatAdjust', 'Điều chỉnh thuế', 14, SUM),
    money('vat', 'Thuế GTGT', 16, CALC_SUM),
    money('total', 'Tổng tiền phiếu', 17, TOTAL),
    money('receivableCustomer', 'Phải thu KH', 16, CALC_SUM),
    money('receivableInsurer', 'Phải thu BH', 16, CALC_SUM),
    money('received', 'Đã thu', 16, CALC_SUM),
    money('receivableLeft', 'Còn phải thu', 16, CALC_SUM),
    money('supplier', 'Chi nhà cung cấp', 16, CALC_SUM),
    money('commission', 'Chi hoa hồng', 16, CALC_SUM),
    money('payable', 'Phải trả', 16, TOTAL),
    money('paid', 'Đã trả', 16, CALC_SUM),
    money('payableLeft', 'Còn phải trả', 16, CALC_SUM),
    money('cost', 'Giá vốn', 16, SUM),
    money('profit', 'Lợi nhuận gộp', 16, CALC_SUM),
    percent('margin', 'Biên LN', 10, CALC),
    text('verdict', 'Kết luận cả phiếu', 28, CALC),
    text('branch', 'Chi nhánh', 22),
  ],
  cash: [
    text('code', 'Mã thu chi', 20),
    date('date', 'Ngày', 12),
    text('type', 'Loại', 8),
    text('cases', 'Mã PDV', 20),
    text('category', 'Hạng mục', 18),
    text('party', 'Đối tượng', 28),
    text('content', 'Nội dung', 28),
    text('method', 'Phương thức', 18),
    money('amount', 'Số tiền', 16, SUM),
    text('status', 'Trạng thái', 14),
    text('place', 'Nơi đối chiếu', 18, CALC),
    ...usage(),
  ],
  out: invoiceColumns(),
  in: invoiceColumns(),
  bank: [
    text('code', 'Mã sao kê', 24),
    date('date', 'Ngày', 12),
    text('source', 'Nguồn', 12),
    text('party', 'Đối tượng', 28),
    text('content', 'Nội dung', 44),
    money('inflow', 'Tiền vào', 16, SUM),
    money('outflow', 'Tiền ra', 16, SUM),
    text('state', 'Tình trạng', 16),
    ...usage(),
  ],
};

export const WORK_CASE_DONE = 'Hoàn thành';
export const WORK_CASE_CANCELLED = 'Đã hủy';

/** Hàng tổng tách thu, chi theo cột này; sheet khác chỉ có một hàng tổng. */
export const WORK_SPLIT_BY: Partial<Record<WorkSheetKey, string>> = {
  work: 'category',
  cash: 'type',
};

/** Hàng Tổng thu, Tổng chi lọc theo chữ đầu của cột phân loại. */
export const WORK_SPLIT_LABELS = ['Thu', 'Chi'] as const;

export function workColumnIndex(sheet: WorkSheetKey, key: string): number {
  const index = WORK_COLUMNS[sheet].findIndex((c) => c.key === key);
  if (index < 0) throw new Error(`Cột không tồn tại: ${sheet}.${key}`);
  return index;
}

export const workColumnLetter = (sheet: WorkSheetKey, key: string): string =>
  getExcelColumnLetter(workColumnIndex(sheet, key) + 1);
