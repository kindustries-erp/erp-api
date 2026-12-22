import type { InvoiceLineItemDto } from '../dto/invoice-line-item.dto';
import type { InvoiceLineListItemDto } from '../dto/invoice-line-list.dto';

export interface SheetColumn<T> {
  header: string;
  width: number;
  value: (row: T, index: number) => string | number | null;
  format?: string;
  /** Có ô tổng ở cuối sheet. */
  total?: boolean;
}

const MONEY = '#,##0;[Red]-#,##0';
const DECIMAL = '#,##0.####;[Red]-#,##0.####';
/** Giá trị cột đánh dấu dòng được cộng vào tổng. */
export const COUNTED_TEXT = 'Có';

const FIELD_TEXT: Record<string, string> = {
  unitPrice: 'Đơn giá',
  vatAmount: 'Thuế GTGT',
  totalAmount: 'Thành tiền',
};

const vatText = (row: InvoiceLineListItemDto): string | null => {
  if (row.vatRateLabel) return row.vatRateLabel;
  if (row.vatRate == null) return null;
  const percent = row.vatRate > 1 ? row.vatRate : row.vatRate * 100;
  return `${Math.round(percent * 100) / 100}%`;
};

const dateText = (iso?: string): string | null =>
  iso ? iso.split('-').reverse().join('/') : null;

export const ITEM_SHEET_COLUMNS: SheetColumn<InvoiceLineItemDto>[] = [
  { header: 'STT', width: 7, value: (_, i) => i + 1 },
  { header: 'Mã hàng', width: 18, value: (r) => r.itemCode ?? null },
  {
    header: 'Tên hàng hóa, dịch vụ',
    width: 50,
    value: (r) => r.description ?? null,
  },
  { header: 'ĐVT', width: 10, value: (r) => r.unit ?? null },
  {
    header: 'Số lượng',
    width: 13,
    value: (r) => r.quantity,
    format: DECIMAL,
    total: true,
  },
  {
    header: 'Đơn giá bình quân',
    width: 18,
    value: (r) => r.averageUnitPrice ?? null,
    format: DECIMAL,
  },
  {
    header: 'Tiền trước thuế',
    width: 18,
    value: (r) => r.preVatAmount,
    format: MONEY,
    total: true,
  },
  {
    header: 'Thuế GTGT',
    width: 16,
    value: (r) => r.vatAmount,
    format: MONEY,
    total: true,
  },
  {
    header: 'Thành tiền',
    width: 18,
    value: (r) => r.totalAmount,
    format: MONEY,
    total: true,
  },
  { header: 'Số dòng', width: 10, value: (r) => r.lineCount, total: true },
];

export const LINE_SHEET_COLUMNS: SheetColumn<InvoiceLineListItemDto>[] = [
  { header: 'STT', width: 7, value: (_, i) => i + 1 },
  { header: 'Ngày HĐ', width: 12, value: (r) => dateText(r.invoiceDate) },
  { header: 'Số HĐ', width: 12, value: (r) => r.invoiceNo ?? null },
  { header: 'Ký hiệu', width: 12, value: (r) => r.serialNo ?? null },
  { header: 'Mã hàng', width: 18, value: (r) => r.itemCode ?? null },
  { header: 'Diễn giải', width: 50, value: (r) => r.description ?? null },
  { header: 'ĐVT', width: 10, value: (r) => r.unit ?? null },
  {
    header: 'Số lượng',
    width: 13,
    value: (r) => r.quantity ?? null,
    format: DECIMAL,
    total: true,
  },
  {
    header: 'Đơn giá',
    width: 16,
    value: (r) => r.unitPrice ?? null,
    format: DECIMAL,
  },
  {
    header: 'Chiết khấu',
    width: 16,
    value: (r) => r.discountAmount ?? 0,
    format: MONEY,
    total: true,
  },
  {
    header: 'Tiền trước thuế',
    width: 18,
    value: (r) => r.preVatAmount ?? 0,
    format: MONEY,
    total: true,
  },
  { header: 'Thuế suất', width: 11, value: vatText },
  {
    header: 'Thuế GTGT',
    width: 16,
    value: (r) => r.vatAmount ?? 0,
    format: MONEY,
    total: true,
  },
  {
    header: 'Thành tiền',
    width: 18,
    value: (r) => r.totalAmount ?? 0,
    format: MONEY,
    total: true,
  },
  {
    header: 'Tính vào tổng',
    width: 14,
    value: (r) => (r.isCounted ? COUNTED_TEXT : 'Không'),
  },
  {
    header: 'Số tự tính',
    width: 28,
    value: (r) =>
      (r.computedFields ?? []).map((f) => FIELD_TEXT[f] ?? f).join(', ') ||
      null,
  },
];
