import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';
import { internalPaidOf } from '../../rules/internal-payment.rules';
import type { CaseDetail } from '../../services/case-detail-query.service';
import { buildRepairQuoteInsurance } from './repair-quote-insurance.model';
import { wholePayment } from './repair-quote-payment.model';

/** Trường dòng cần cho báo giá: chung cho dòng thực làm và dòng xuất hóa đơn. */
type CaseLine = Pick<
  NonNullable<CaseDetail['services']>[number],
  | 'productCode'
  | 'productName'
  | 'description'
  | 'productTypeCode'
  | 'unitName'
  | 'quantity'
  | 'unitPrice'
  | 'amountBeforeTax'
  | 'lineDiscountAmount'
  | 'taxRate'
> & { lineDiscountRate?: number | null };

/** Dòng xuất hóa đơn đưa vào báo giá (đã có thành tiền trước và sau thuế). */
export type RepairQuoteInvoiceLine = CaseLine & {
  lineNumber: number;
  amountWithTax: number;
};

/** Nhóm "Nhân công - Dịch vụ" là dòng có loại hàng `DV`; còn lại là vật tư phụ tùng. */
const SERVICE_TYPE_CODE = 'DV';

const num = (value: number | null | undefined) => value ?? 0;
const pad = (n: number) => String(n).padStart(2, '0');

/** Ngày `dd/MM/yyyy` và giờ `HH:mm` theo giờ Việt Nam; trống thì null. */
export function vnDateTimeParts(value: string | Date | null | undefined) {
  if (!value) return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  const w = toVnWall(instant);
  return {
    date: `${pad(w.getUTCDate())}/${pad(w.getUTCMonth() + 1)}/${w.getUTCFullYear()}`,
    time: `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}`,
  };
}

/** Số điện thoại lưu dạng 84xxxxxxxxx / 0xxxxxxxxx hiển thị `+84 912 345 678`; dạng khác giữ nguyên. */
export function formatQuotePhone(stored: string | null | undefined): string {
  if (!stored) return '';
  const digits = stored.replace(/\D/g, '');
  const local = digits.startsWith('84')
    ? digits.slice(2)
    : digits.replace(/^0/, '');
  if (local.length !== 9) return stored;
  return `+84 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

const lineAmount = (line: CaseLine) =>
  line.amountBeforeTax ?? num(line.quantity) * num(line.unitPrice);
const lineAfterDiscount = (line: CaseLine) =>
  lineAmount(line) - num(line.lineDiscountAmount);
const sum = (lines: CaseLine[], pick: (line: CaseLine) => number) =>
  lines.reduce((total, line) => total + pick(line), 0);

export interface RepairQuoteRow {
  stt: number;
  code: string;
  name: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  discountRate: number | null;
  afterDiscount: number;
  taxRate: number | null;
}

export interface RepairQuoteGroup {
  rows: RepairQuoteRow[];
  amount: number;
  afterDiscount: number;
}

function toGroup(lines: CaseLine[]): RepairQuoteGroup {
  return {
    rows: lines.map((line, index) => ({
      stt: index + 1,
      code: line.productCode ?? '',
      name: line.productName ?? line.description ?? '',
      unit: line.unitName ?? '',
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      amount: lineAmount(line),
      discountRate: line.lineDiscountRate || null,
      afterDiscount: lineAfterDiscount(line),
      taxRate: line.taxRate || null,
    })),
    amount: sum(lines, lineAmount),
    afterDiscount: sum(lines, lineAfterDiscount),
  };
}

/**
 * Đưa dòng xuất hóa đơn về dạng dòng báo giá: `amountBeforeTax` của báo giá là thành tiền trước chiết
 * khấu (SL × đơn giá), cột "sau chiết khấu" tự trừ chiết khấu.
 */
export function toQuoteInvoiceLines(
  lines: ReadonlyArray<RepairQuoteInvoiceLine>,
): RepairQuoteInvoiceLine[] {
  return lines.map((l) => ({
    ...l,
    amountBeforeTax: r2(num(l.quantity ?? 1) * num(l.unitPrice)),
  }));
}

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Tổng báo giá theo dòng hóa đơn: tổng = Σ có thuế; VAT = tổng − (tạm tính − chiết khấu). */
function invoiceQuoteTotals(lines: ReadonlyArray<RepairQuoteInvoiceLine>) {
  const subtotal = r2(
    sum([...lines], (l) => num(l.quantity ?? 1) * num(l.unitPrice)),
  );
  const discount = r2(sum([...lines], (l) => num(l.lineDiscountAmount)));
  const total = r2(lines.reduce((s, l) => s + l.amountWithTax, 0));
  return { subtotal, discount, vat: r2(total - (subtotal - discount)), total };
}

/**
 * Dữ liệu "Báo giá sửa chữa" của một phiếu: thông tin khách/xe, hai nhóm hạng mục và tổng tiền. Cùng công
 * thức với bản in A4 phía web (`garageCasePrint.helper.ts`).
 */
export function buildRepairQuoteModel(
  record: CaseDetail,
  invoiceLines?: ReadonlyArray<RepairQuoteInvoiceLine>,
) {
  const quote = record.quoteDetail;
  const active: CaseLine[] = invoiceLines
    ? toQuoteInvoiceLines(invoiceLines).sort(
        (a, b) => a.lineNumber - b.lineNumber,
      )
    : (record.services ?? [])
        .filter((line) => !line.externalDeletedAt)
        .sort((a, b) => a.lineNumber - b.lineNumber);
  const isService = (line: CaseLine) =>
    line.productTypeCode === SERVICE_TYPE_CODE;
  const services = active.filter(isService);
  const parts = active.filter((line) => !isService(line));
  const received = vnDateTimeParts(record.issuedAt ?? record.receivedAt);
  const expected = vnDateTimeParts(record.expectedCompletionAt);

  // Dòng hóa đơn: tổng lấy từ chính các dòng (đã khớp tổng phiếu); dòng thực làm: theo đầu phiếu.
  const invoiceTotals = invoiceLines ? invoiceQuoteTotals(invoiceLines) : null;
  const subtotal =
    invoiceTotals?.subtotal ?? quote?.preTaxAmount ?? sum(active, lineAmount);
  const discount =
    invoiceTotals?.discount ??
    quote?.discountAmount ??
    sum(active, (l) => num(l.lineDiscountAmount));
  const vat = invoiceTotals?.vat ?? num(record.vatAmount);
  const total =
    invoiceTotals?.total ??
    record.totalAmountWithTax ??
    subtotal - discount + vat;
  /** Dòng hóa đơn riêng đã là số khách trả nên không hiện khoản này. */
  const internalPaid = invoiceTotals ? 0 : internalPaidOf(quote);
  const payment = wholePayment(
    record.totalAmountWithTax ?? total,
    num(record.paidAmount),
  );
  const groups = { services: toGroup(services), parts: toGroup(parts) };

  return {
    party: {
      caseCode: record.caseCode ?? '',
      customerName: record.voucherCustomerName ?? record.customerName ?? '',
      address: quote?.customerAddress ?? '',
      phone: formatQuotePhone(quote?.customerPhone ?? record.customerPhone),
      taxCode: quote?.taxCode ?? '',
      driverName: quote?.driverName ?? '',
      licensePlate: record.licensePlate ?? '',
      brand: record.vehicleBrandName ?? '',
      model: record.vehicleModelName ?? '',
      chassisNumber: record.chassisNumber ?? '',
      engineNumber: quote?.engineNumber ?? '',
      odometer:
        quote?.odometerKm == null
          ? ''
          : quote.odometerKm.toLocaleString('vi-VN'),
      receivedDate: received?.date ?? '',
      receivedTime: received?.time ?? '',
      expectedDelivery: expected ? `${expected.date} ${expected.time}` : '',
      advisorName: record.advisorName ?? '',
      completionNote: record.completionNote?.trim() ?? '',
    },
    ...groups,
    /** Có với xe bảo hiểm: in theo mẫu tách khách trả và bảo hiểm trả. */
    insurance: quote?.isInsuranceVehicle
      ? buildRepairQuoteInsurance(record, groups)
      : null,
    totals: { subtotal, discount, internalPaid, vat, total, ...payment },
  };
}

export type RepairQuoteModel = ReturnType<typeof buildRepairQuoteModel>;
