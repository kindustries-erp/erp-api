import {
  reconLinkKey,
  type ReconRowError,
  type ReconSnapshotRow,
  type ReconUploadedRow,
} from '@/v2/core/engines/reconciliation';
import {
  type InvoicePurpose,
  isInvoicePurposeFor,
} from '@/v2/modules/posting-rules-finance/services/invoice-purpose.service';
import { isPurposeAllowedForDirection } from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';

import type {
  FinanceWebData,
  FinanceWebDraftRow,
  FinanceWebField,
  FinanceWebInvoice,
  FinanceWebInvoiceField,
  FinanceWebPair,
  FinanceWebSource,
} from './reconciliation-finance-web.types';

const cents = (n: number) => Math.round(n * 100);

/** Giá trị ô của dòng tiền, cùng dạng engine so dùng. */
export function financeFieldValue(
  source: FinanceWebSource,
  field: FinanceWebField,
): string | null {
  if (field === 'branchIds') return source.branchIds.join(',') || null;
  return source[field]?.trim() || null;
}

/** Giá trị ô của hóa đơn, cùng dạng engine so dùng. */
export const invoiceFieldValue = (
  invoice: FinanceWebInvoice,
  field: FinanceWebInvoiceField,
): string | null =>
  (field === 'invoicePurpose' ? invoice.purposeId : invoice.note) ?? null;

const pairMap = (pairs: FinanceWebPair[]) =>
  new Map(pairs.map((p) => [reconLinkKey(p.sourceId, p.invoiceId), p]));

const cleanText = (value: string | null | undefined) => value?.trim() || null;

export const financeHasFills = (row: FinanceWebDraftRow): boolean =>
  row.kind !== 'MEMO';

/** Bỏ ghi chú riêng đã xóa trắng; chữ trống thành null. Khóa luôn tính lại từ nội dung. */
export function compactFinanceDraft(
  rows: FinanceWebDraftRow[],
): FinanceWebDraftRow[] {
  return rows.flatMap((row): FinanceWebDraftRow[] => {
    if (row.kind === 'MEMO') {
      const text = row.text.trim();
      return text ? [{ id: row.id, kind: 'MEMO', text }] : [];
    }
    if (row.kind === 'FIELD') {
      const { sourceId, field } = row;
      const id = `field:${sourceId}:${field}`;
      return [
        { id, kind: 'FIELD', sourceId, field, value: cleanText(row.value) },
      ];
    }
    if (row.kind === 'INVOICE') {
      const { invoiceId, field } = row;
      const id = `field:${invoiceId}:${field}`;
      return [
        { id, kind: 'INVOICE', invoiceId, field, value: cleanText(row.value) },
      ];
    }
    const { sourceId, invoiceId, amount } = row;
    const id = `link:${sourceId}:${invoiceId}`;
    const note = cleanText(row.note);
    return [{ id, kind: 'LINK', sourceId, invoiceId, amount, note }];
  });
}

/**
 * Đặt nháp vào số liệu mới. Ô hệ thống đã có đúng giá trị thì bỏ. Ô mà hệ thống đã đổi sang giá trị khác thì giữ và
 * báo lại (`moved`). Ô không còn chỗ (dòng tiền, hóa đơn không còn, cặp đã thuộc phiếu garage) thì bỏ và báo lại.
 */
export function rebaseFinanceDraft(
  next: FinanceWebData,
  draft: FinanceWebDraftRow[],
  old: FinanceWebData | undefined,
): { draft: FinanceWebDraftRow[]; moved: string[] } {
  const sources = new Map(next.sources.map((s) => [s.id, s]));
  const before = new Map((old?.sources ?? []).map((s) => [s.id, s]));
  const invoices = new Map(next.invoices.map((i) => [i.id, i]));
  const oldInvoices = new Map((old?.invoices ?? []).map((i) => [i.id, i]));
  const pairs = pairMap(next.pairs);
  const oldPairs = pairMap(old?.pairs ?? []);
  const moved: string[] = [];
  const kept = draft.filter((row) => {
    if (row.kind === 'MEMO') return true;
    if (row.kind === 'INVOICE') {
      const invoice = invoices.get(row.invoiceId);
      const now = invoice ? invoiceFieldValue(invoice, row.field) : null;
      if (invoice && now === row.value) return false;
      const was = oldInvoices.get(row.invoiceId);
      if (!invoice || (was && invoiceFieldValue(was, row.field) !== now)) {
        moved.push(row.id);
      }
      return !!invoice;
    }
    const source = sources.get(row.sourceId);
    if (row.kind === 'FIELD') {
      const now = source ? financeFieldValue(source, row.field) : null;
      if (source && now === row.value) return false;
      const was = before.get(row.sourceId);
      if (!source || (was && financeFieldValue(was, row.field) !== now)) {
        moved.push(row.id);
      }
      return !!source;
    }
    const key = reconLinkKey(row.sourceId, row.invoiceId);
    const pair = pairs.get(key);
    const now = cents(pair?.amount ?? 0);
    if (now === cents(row.amount)) return false;
    const lost = !source || !invoices.has(row.invoiceId) || !!pair?.garage;
    if (lost || now !== cents(oldPairs.get(key)?.amount ?? 0)) {
      moved.push(row.id);
    }
    return !lost;
  });
  return { draft: kept, moved };
}

export interface FinanceDraftRead {
  /** Số liệu lúc người dùng xem, chỉ của chứng từ có sửa. */
  snapshot: ReconSnapshotRow[];
  uploaded: ReconUploadedRow[];
  errors: ReconRowError[];
  /** Số hàng trong lô → khóa nháp, để web chỉ đúng ô lỗi. */
  draftKeys: Record<string, string>;
}

/** Nháp thành các dòng cho engine so ba chiều. Ô sai quy tắc thành lỗi, không đi tiếp. */
export function readFinanceDraft(
  data: FinanceWebData,
  draft: FinanceWebDraftRow[],
  purposes: InvoicePurpose[] = [],
): FinanceDraftRead {
  const sources = new Map(data.sources.map((s) => [s.id, s]));
  const invoices = new Map(data.invoices.map((i) => [i.id, i]));
  const pairs = pairMap(data.pairs);
  const partners = new Set(data.partners.map((p) => p.id));
  const branches = new Set(data.branches.map((b) => b.id));
  const purposeOf = new Map(purposes.map((p) => [p.id, p]));
  const out: FinanceDraftRead = {
    snapshot: [],
    uploaded: [],
    errors: [],
    draftKeys: {},
  };
  const problem = (
    row: Exclude<FinanceWebDraftRow, { kind: 'MEMO' }>,
  ): string | null => {
    if (row.kind === 'INVOICE') {
      const invoice = invoices.get(row.invoiceId);
      if (!invoice) return 'Hóa đơn không có trong phiên này';
      if (row.field !== 'invoicePurpose' || row.value === null) return null;
      const purpose = purposeOf.get(row.value);
      if (!purpose?.isActive) return 'Mục đích không có trong danh sách';
      // `direction` của phiên là chiều tiền: tiền thu ứng với hóa đơn bán (OUT).
      return isInvoicePurposeFor(
        purpose,
        invoice.direction === 'IN' ? 'OUT' : 'IN',
      )
        ? null
        : 'Mục đích này không dùng cho loại hóa đơn mua, bán của hàng này';
    }
    const source = sources.get(row.sourceId);
    if (!source) return 'Dòng tiền không có trong phiên này';
    if (row.kind === 'LINK') {
      const invoice = invoices.get(row.invoiceId);
      if (!invoice) return 'Hóa đơn không có trong phiên này';
      const pair = pairs.get(reconLinkKey(row.sourceId, row.invoiceId));
      if (pair?.garage) return garageLockMessage(pair.garage.caseCode);
      if (!pair && !row.amount) return 'Nhập số tiền cấn';
      return invoice.direction === source.direction
        ? null
        : 'Hóa đơn không đúng chiều thu, chi của dòng tiền';
    }
    const { field, value } = row;
    if (value === null) return null;
    if (field === 'partnerId' && !partners.has(value)) {
      return 'Đối tác không có trong danh sách';
    }
    if (
      field === 'branchIds' &&
      !value.split(',').every((b) => branches.has(b))
    ) {
      return 'Chi nhánh không có trong danh sách';
    }
    return field === 'purpose' &&
      !isPurposeAllowedForDirection(value, source.direction)
      ? 'Mục đích này không dùng cho chiều thu, chi của dòng tiền'
      : null;
  };
  const touched = new Set<string>();
  draft.forEach((row, index) => {
    if (row.kind === 'MEMO') return;
    const rowNumber = index + 1;
    out.draftKeys[rowNumber] = row.id;
    const message = problem(row);
    if (message) {
      out.errors.push({ rowNumber, message });
      return;
    }
    if (row.kind === 'INVOICE') {
      const invoice = invoices.get(row.invoiceId)!;
      const line = {
        entityId: row.invoiceId,
        linkId: null,
        amount: null,
      };
      out.snapshot.push({
        ...line,
        key: out.snapshot.length + 1,
        fields: {
          invoicePurpose: invoiceFieldValue(invoice, 'invoicePurpose'),
          invoiceNote: invoiceFieldValue(invoice, 'invoiceNote'),
        },
      });
      out.uploaded.push({
        ...line,
        rowNumber,
        key: null,
        note: null,
        fields: { [row.field]: row.value },
      });
      return;
    }
    touched.add(row.sourceId);
    const link = row.kind === 'LINK';
    out.uploaded.push({
      rowNumber,
      key: null,
      entityId: row.sourceId,
      linkId: link ? row.invoiceId : null,
      amount: link ? row.amount : null,
      note: link ? (row.note ?? null) : null,
      fields: link ? {} : { [row.field]: row.value },
    });
  });
  for (const id of touched) {
    const source = sources.get(id)!;
    const own = data.pairs.filter((p) => p.sourceId === id);
    const fields = {
      partnerId: financeFieldValue(source, 'partnerId'),
      purpose: financeFieldValue(source, 'purpose'),
      branchIds: financeFieldValue(source, 'branchIds'),
      note: financeFieldValue(source, 'note'),
    };
    for (const pair of own.length ? own : [null]) {
      out.snapshot.push({
        key: out.snapshot.length + 1,
        entityId: id,
        linkId: pair?.invoiceId ?? null,
        amount: pair?.amount ?? null,
        fields,
      });
    }
  }
  return out;
}

export const garageLockMessage = (caseCode: string) =>
  `Khoản này do phiếu ${caseCode} tạo, sửa ở đối soát garage`;
