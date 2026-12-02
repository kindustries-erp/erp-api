import {
  PERIOD_DEBT_GROUP_KEYS,
  PERIOD_DEBT_GROUP_TITLES,
  type PeriodDebtCaseRow,
  type PeriodDebtGroupKey,
  type PeriodDebtGroupSection,
} from '../dto/period-report.types';
import type {
  LegacyCaseInvoice,
  LegacyCaseInvoiceInfo,
} from '../legacy-source/legacy-case-invoice-info.reader';
import {
  isEnterprisePartner,
  isInsuranceBuyer,
} from './period-debt-partner.helper';

/** Một dòng phải thu của sổ nợ `debts_garage` (một phần khách hoặc bảo hiểm của phiếu). */
export interface PeriodReceivableLedgerRow {
  caseId: string;
  partyType: 'CUSTOMER' | 'INSURER';
  licensePlate: string;
  caseCode: string;
  customerCode: string;
  customerName: string;
  originalAmount: number;
  settledAmount: number;
  balanceAmount: number;
  /** `due_base_date` (YYYY-MM-DD). */
  dueDate: string | null;
}

export interface PeriodDebtGroupInput {
  rows: PeriodReceivableLedgerRow[];
  invoiceInfo: Map<string, LegacyCaseInvoiceInfo>;
  /** Chi phí phải trả của mỗi phiếu (tổng dòng PAYABLE của sổ nợ). */
  payableCost: Map<string, number>;
  /** Ngày tính tuổi nợ (YYYY-MM-DD, giờ VN). */
  asOfDate: string;
}

/** Hóa đơn khớp với một phần phải thu của phiếu. Cùng luật V1. */
interface Part {
  key: PeriodDebtGroupKey;
  row: PeriodReceivableLedgerRow;
  invoice?: LegacyCaseInvoice;
  vat: number;
  share: number;
}

interface Group {
  section: PeriodDebtGroupKey;
  title: string;
  taxCode: string;
  hasInvoice: boolean;
  billed: number;
  invoiceNos: string[];
  parts: Part[];
}

const NO_INFO: LegacyCaseInvoiceInfo = {
  vatTotal: 0,
  vatCustomer: 0,
  vatInsurer: 0,
  insuranceCar: false,
  invoices: [],
};
const DAY_MS = 86_400_000;
/** Lệch tối đa giữa tổng hóa đơn và phần bảo hiểm khi đoán hóa đơn bảo hiểm. */
const INSURER_INVOICE_TOLERANCE = 1000;

function daysBetween(from: string | null, to: string): number {
  if (!from) return 0;
  const diff = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(diff) ? Math.max(0, Math.floor(diff / DAY_MS)) : 0;
}

/** Tách phiếu thành phần khách và phần bảo hiểm, gắn hóa đơn, VAT và tỷ trọng (luật V1). */
function splitCase(
  rows: PeriodReceivableLedgerRow[],
  info: LegacyCaseInvoiceInfo,
): Part[] {
  const kh = rows.find((r) => r.partyType === 'CUSTOMER');
  const bh = rows.find((r) => r.partyType === 'INSURER');
  const dueKH = kh?.originalAmount ?? 0;
  const dueBH = bh?.originalAmount ?? 0;
  const total = dueKH + dueBH;
  const vatKH = info.vatCustomer || (dueBH <= 0 ? info.vatTotal : 0);
  const vatBH =
    info.vatInsurer || (dueBH > 0 ? Math.max(0, info.vatTotal - vatKH) : 0);

  const list = info.invoices;
  let bhInvoice = list.find((i) => isInsuranceBuyer(i.buyerName));
  if (
    !bhInvoice &&
    dueBH > 0 &&
    list.length === 1 &&
    info.insuranceCar &&
    Math.abs(list[0].totalAmount - dueBH) <= INSURER_INVOICE_TOLERANCE
  ) {
    bhInvoice = list[0];
  }
  const khInvoice =
    list.find((i) => i !== bhInvoice && !isInsuranceBuyer(i.buyerName)) ??
    list.find((i) => i !== bhInvoice);

  const parts: Part[] = [];
  if (bh && dueBH > 0) {
    parts.push({
      key: 'insurance',
      row: bh,
      invoice: bhInvoice,
      vat: vatBH,
      share: dueBH / total,
    });
  }
  if (kh && dueKH > 0) {
    const enterprise = isEnterprisePartner(
      khInvoice?.buyerTaxCode,
      khInvoice?.buyerName,
      kh.customerName,
    );
    parts.push({
      key: enterprise ? 'enterprise' : 'individual',
      row: kh,
      invoice: khInvoice,
      vat: vatKH,
      share: dueKH / total,
    });
  }
  return parts;
}

/** Khóa và tên nhóm đối tác của một phần phải thu, cùng cách đặt của V1. */
function groupOf(part: Part): { id: string; title: string; taxCode: string } {
  const inv = part.invoice;
  const category = inv
    ? 'WITH_INVOICE'
    : part.vat > 0
      ? 'PENDING_INVOICE'
      : 'NO_INVOICE';
  if (part.key === 'insurance') {
    const title =
      inv?.buyerName ||
      (part.vat > 0
        ? 'Bảo hiểm chưa xuất / chưa đính kèm HĐ'
        : 'Bảo hiểm chưa có HĐ');
    return {
      id: `INS_${category}_${inv?.buyerName || '__NO_INVOICE__'}`,
      title,
      taxCode: inv?.buyerTaxCode ?? '',
    };
  }
  const title =
    inv?.buyerName ||
    part.row.customerName ||
    (part.vat > 0
      ? 'Khách hàng chưa xuất / chưa đính kèm HĐ'
      : 'Khách hàng chưa có HĐ');
  const who =
    inv?.buyerTaxCode || inv?.buyerName || part.row.customerName || 'UNKNOWN';
  return {
    id: `${part.key.toUpperCase()}_${category}_${who}`,
    title,
    taxCode: inv?.buyerTaxCode ?? '',
  };
}

function toCaseRow(
  part: Part,
  group: Group,
  input: PeriodDebtGroupInput,
  totalBilled: number,
): PeriodDebtCaseRow {
  const { row } = part;
  const days = daysBetween(row.dueDate, input.asOfDate);
  const remaining = row.balanceAmount;
  const bucket = (min: number, max: number) =>
    remaining > 0 && days >= min && days <= max ? remaining : 0;
  const invoiceNo = part.invoice?.invoiceNo || group.invoiceNos[0];
  return {
    caseId: row.caseId,
    soChungTu: row.caseCode,
    bienSoXe: row.licensePlate,
    partnerTitle: group.title || row.customerName || 'Khách lẻ',
    partnerCode: row.customerCode || group.taxCode,
    payerType: part.key === 'insurance' ? 'Thu BH' : 'Thu KH',
    invoiceAndVat: invoiceNo
      ? `#${invoiceNo}`
      : part.vat > 0
        ? 'Chưa HĐ (Có VAT)'
        : 'Không VAT',
    totalAmount: row.originalAmount,
    paidAmount: row.settledAmount,
    balanceAmount: remaining,
    aging0_30: bucket(0, 30),
    aging31_60: bucket(31, 60),
    aging61_90: bucket(61, 90),
    agingOver90: bucket(91, Number.POSITIVE_INFINITY),
    shareRate: totalBilled > 0 ? row.originalAmount / totalBilled : 0,
    maxAgingDays: days,
    completedDate: row.dueDate,
    costAmount: (input.payableCost.get(row.caseId) ?? 0) * part.share,
    hasVat: part.vat > 0,
  };
}

/**
 * Phải thu trong kỳ theo nhóm đối tượng: Doanh nghiệp, Cá nhân, Bảo hiểm (luật V1).
 * Số tiền, đã thu, còn lại lấy từ sổ nợ V2; tuổi nợ tính từ `due_base_date` tới ngày xuất.
 * Đối tác trong nhóm sắp theo phải thu giảm dần; phiếu giữ thứ tự của `rows`.
 */
export function buildPeriodDebtGroups(
  input: PeriodDebtGroupInput,
): PeriodDebtGroupSection[] {
  const byCase = new Map<string, PeriodReceivableLedgerRow[]>();
  for (const row of input.rows) {
    const list = byCase.get(row.caseId) ?? [];
    list.push(row);
    byCase.set(row.caseId, list);
  }

  const groups = new Map<string, Group>();
  let totalBilled = 0;
  for (const [caseId, rows] of byCase) {
    const parts = splitCase(rows, input.invoiceInfo.get(caseId) ?? NO_INFO);
    for (const part of parts) {
      totalBilled += part.row.originalAmount;
      const meta = groupOf(part);
      const group = groups.get(meta.id) ?? {
        section: part.key,
        title: meta.title,
        taxCode: meta.taxCode,
        hasInvoice: Boolean(part.invoice),
        billed: 0,
        invoiceNos: [],
        parts: [],
      };
      const no = part.invoice?.invoiceNo;
      if (no && !group.invoiceNos.includes(no)) group.invoiceNos.push(no);
      group.billed += part.row.originalAmount;
      group.parts.push(part);
      groups.set(meta.id, group);
    }
  }

  const sorted = [...groups.values()].sort((a, b) => b.billed - a.billed);
  return PERIOD_DEBT_GROUP_KEYS.map((key) => {
    const own = sorted.filter((g) => g.section === key);
    const cases = own.flatMap((g) =>
      g.parts.map((p) => toCaseRow(p, g, input, totalBilled)),
    );
    const sum = (pick: (c: PeriodDebtCaseRow) => number) =>
      cases.reduce((acc, c) => acc + pick(c), 0);
    const withInvoiceAmount = own
      .filter((g) => g.hasInvoice)
      .reduce((acc, g) => acc + g.billed, 0);
    const totalAmount = sum((c) => c.totalAmount);
    return {
      key,
      title: PERIOD_DEBT_GROUP_TITLES[key],
      partnerCount: own.length,
      caseCount: cases.length,
      vehicleCount: new Set(cases.map((c) => c.bienSoXe).filter(Boolean)).size,
      totalAmount,
      paidAmount: sum((c) => c.paidAmount),
      balanceAmount: sum((c) => c.balanceAmount),
      costAmount: sum((c) => c.costAmount),
      withInvoiceAmount,
      noInvoiceAmount: totalAmount - withInvoiceAmount,
      cases,
    };
  });
}
