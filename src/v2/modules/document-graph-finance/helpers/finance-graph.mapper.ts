import type { TraceabilityRelationType } from '@/common/dto/document-traceability.dto';
import { buildInvoiceTraceNodeFields } from '@/common/services/document-traceability-node.helper';
import type { GraphEdge, GraphNode } from '@/v2/core/engines/document-graph';

import type { CaseSettlementDetail } from '@/v2/modules/cases-garage/helpers/case-settlement-detail.sql';
import type { CaseGraphRow } from './garage-graph.sql';
import { caseStatusName } from '@/v2/modules/cases-garage/helpers/case-status-label.helper';
import type {
  GraphInvoiceRow,
  GraphJournalRow,
  GraphTransactionRow,
} from './finance-graph.sql';

/** Id nút, id cạnh và nhãn giữ như sơ đồ trước: web dựa vào id để mở và gỡ chứng từ. */

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;

const CASE_STATUS_VARIANT: Record<string, GraphNode['statusVariant']> = {
  COMPLETED: 'default',
  CANCELLED: 'danger',
};
/** Nút phiếu dịch vụ không kèm số tiền; số của phiếu gốc do `applyCaseFiguresToGraph` điền. */
export const toCaseNode = (row: CaseGraphRow): GraphNode => ({
  id: row.id,
  docType: 'GARAGE_CASE',
  docNo: row.caseCode || `PDV-${row.id.slice(0, 8)}`,
  title: row.licensePlate ? `Sổ báo giá (${row.licensePlate})` : 'Sổ báo giá',
  date: row.issuedOn,
  amount: null,
  status: caseStatusName(row.statusName, row.status),
  statusVariant: CASE_STATUS_VARIANT[row.status] ?? 'secondary',
  partnerName: row.customerName,
  metadata: {
    caseDbId: row.id,
    hdPhieuDichVuId: row.externalId,
    bienSoXe: row.licensePlate,
    soChungTu: row.caseCode,
    tinhTrangDichVu: row.kgaraStatusCode,
  },
});

export const toInvoiceNode = (
  row: GraphInvoiceRow,
  titlePrefix?: string,
): GraphNode => ({
  id: row.id,
  docType: 'INVOICE',
  docNo: row.invoice_no,
  date: row.invoice_date,
  status: row.status,
  statusVariant:
    row.status === 'CONFIRMED' || row.status === 'ACTIVE'
      ? 'default'
      : 'secondary',
  ...buildInvoiceTraceNodeFields(row, titlePrefix),
});

export function toTransactionNode(row: GraphTransactionRow): GraphNode {
  const receipt = row.voucherType === 'RECEIPT';
  const bank = row.sourceType === 'BANK';
  const kind = bank
    ? receipt
      ? 'Giấy báo có'
      : 'Ủy nhiệm chi'
    : receipt
      ? 'Phiếu thu'
      : 'Phiếu chi';
  const source = bank
    ? [row.bankName || 'Ngân hàng', row.accountNumber]
        .filter(Boolean)
        .join(' - ')
    : row.cashBookName || 'Sổ quỹ';
  return {
    id: row.id,
    docType: 'BANK_TXN',
    docNo:
      row.referenceNumber ||
      row.voucherCode ||
      `${receipt ? 'GBC' : 'UNC'}-${row.id.slice(0, 8)}`,
    title: `${kind} (${source})`,
    date: row.transDate,
    amount: Number(row.amount) || 0,
    status: 'RECORDED',
    statusVariant: 'default',
    partnerName: row.partnerName,
    metadata: { sourceType: row.sourceType, isCredit: receipt },
  };
}

export const manualNodeId = (settlementId: string) => `manual-${settlementId}`;

/** Khoản thu chi garage chưa nối dòng tiền nào. */
export function toManualNode(row: CaseSettlementDetail): GraphNode {
  const receipt = row.settlementType === 'RECEIPT';
  return {
    id: manualNodeId(row.id),
    docType: 'BANK_TXN',
    docNo: row.receiptNumber?.trim() ?? '',
    title: `${receipt ? 'Khoản thu ngoài ERP' : 'Khoản chi ngoài ERP'} (${row.partnerName || 'Nội bộ'})`,
    date: row.transDate,
    amount: row.amount,
    netOffAmount: row.amount,
    status: 'MANUAL_NOTE',
    statusVariant: 'outline',
    partnerName: row.partnerName,
    metadata: {
      isOffSystem: true,
      settlementType: row.settlementType,
      note: row.note,
      category: row.category,
    },
  };
}

export const toJournalNode = (
  row: GraphJournalRow,
  kind: string,
): GraphNode => ({
  id: row.id,
  docType: 'JOURNAL_ENTRY',
  docNo: row.entryNo ?? `BT-${row.id.slice(0, 8)}`,
  title: row.entryNo ? `${kind} (${row.entryNo})` : kind,
  date: row.entryDate,
  amount: row.totalAmount === null ? null : Number(row.totalAmount),
  status: row.status,
  statusVariant: row.status === 'POSTED' ? 'default' : 'secondary',
});

export const caseInvoiceEdge = (
  caseId: string,
  invoice: GraphInvoiceRow,
): GraphEdge => {
  const out = invoice.direction === 'OUT';
  return {
    id: `e-case-${caseId}-inv-${invoice.id}`,
    source: caseId,
    target: invoice.id,
    relationType: out ? 'INVOICED_FROM' : 'EXPENSE_FOR',
    label: out ? 'Doanh thu dịch vụ (HĐ Bán)' : 'Chi phí vật tư (HĐ Mua)',
  };
};

/** `viaInvoice`: dòng tiền này cũng cấn trừ hóa đơn của phiếu, nên cạnh trực tiếp chỉ là bắc cầu. */
export const caseTransactionEdge = (
  caseId: string,
  transactionId: string,
  amount: number,
  receipt: boolean,
  viaInvoice = false,
): GraphEdge => ({
  id: `e-case-${caseId}-txn-${transactionId}`,
  source: caseId,
  target: transactionId,
  relationType: 'NET_OFF',
  label: viaInvoice
    ? `Đã gắn qua HĐ (${money(amount)})`
    : `${receipt ? 'Thu trực tiếp' : 'Chi trực tiếp'}: ${money(amount)}`,
  amount,
  ...(viaInvoice ? { isTransitive: true } : {}),
});

export const caseManualEdge = (
  caseId: string,
  row: CaseSettlementDetail,
): GraphEdge => ({
  id: `e-case-${caseId}-manual-${row.id}`,
  source: caseId,
  target: manualNodeId(row.id),
  relationType: 'NET_OFF',
  label: `${row.settlementType === 'RECEIPT' ? 'Thu ngoài ERP' : 'Chi ngoài ERP'}: ${money(row.amount)}`,
  amount: row.amount,
});

/** Số tiền null là chỉ liên kết tra cứu, không cấn trừ. */
export const invoiceTransactionEdge = (
  invoiceId: string,
  transactionId: string,
  amount: number | null,
): GraphEdge =>
  amount === null
    ? {
        id: `e-link-${invoiceId}-txn-${transactionId}`,
        source: invoiceId,
        target: transactionId,
        relationType: 'CASHFLOW_LINK',
        label: 'Hóa đơn liên kết (không cấn trừ)',
      }
    : {
        id: `e-inv-${invoiceId}-txn-${transactionId}`,
        source: invoiceId,
        target: transactionId,
        relationType: 'NET_OFF',
        label: `Cấn trừ: ${money(amount)}`,
        amount,
      };

/** Cạnh luôn đi từ hóa đơn điều chỉnh/thay thế tới hóa đơn gốc. */
export const invoiceRelationEdge = (
  followerId: string,
  originalId: string,
  relationType: Extract<TraceabilityRelationType, 'ADJUSTS' | 'REPLACES'>,
): GraphEdge => ({
  id: `e-inv-${followerId}-rel-${originalId}`,
  source: followerId,
  target: originalId,
  relationType,
  label:
    relationType === 'ADJUSTS'
      ? 'Điều chỉnh cho HĐ gốc'
      : 'Thay thế cho HĐ gốc',
});

export const journalEdge = (
  source: GraphNode,
  journalId: string,
): GraphEdge => ({
  id: `e-${source.docType === 'INVOICE' ? 'inv' : 'txn'}-${source.id}-gl-${journalId}`,
  source: source.id,
  target: journalId,
  relationType: 'JOURNAL_POSTED',
  label: 'Hạch toán sổ cái',
});
