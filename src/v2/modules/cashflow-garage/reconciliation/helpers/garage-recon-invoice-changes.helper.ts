import { normalizeInvoiceNo } from '@/v2/modules/invoices-finance/helpers/invoice-no.helper';

import { GARAGE_RECON_HINTS } from './garage-recon-hints';
import {
  groupSignature,
  type GarageReconCaseState,
  type GarageReconChange,
  type GarageReconCurrent,
} from './garage-recon-changes.helper';
import {
  GARAGE_RECON_DIRECTION_LABELS,
  GARAGE_RECON_INVOICE_SHEET,
  type GarageReconInvoiceParsedRow,
} from './garage-recon-invoice-sheet.helper';
import type { GarageReconRowError } from './garage-recon-rows.helper';
import type {
  GarageReconExportSnapshot,
  GarageReconInvoiceTexts,
} from './garage-recon.types';

/** Một dòng thêm hóa đơn đã đọc xong, chờ tra hóa đơn trong DB. */
export interface GarageReconInvoiceCandidate {
  rowNumber: number;
  caseId: string;
  caseCode: string;
  linkType: 'IN' | 'OUT';
  serialNo: string;
  invoiceNo: string;
  /** Số HĐ đã chuẩn hóa (`invoice_no_normalized`). */
  invoiceNoNormalized: string;
  /** Bắt buộc với hóa đơn vào; hóa đơn ra điền thì dùng để lọc thêm. */
  sellerTaxCode: string | null;
  note: string | null;
}

/** Khóa tra hóa đơn của một dòng (cùng thứ tự với danh sách dòng). */
export const invoiceLookupKey = (c: GarageReconInvoiceCandidate) =>
  [
    c.serialNo.toUpperCase(),
    c.invoiceNoNormalized,
    c.linkType,
    c.sellerTaxCode ?? '',
  ].join('|');

export const invoiceLabel = (t: { serialNo: string; invoiceNo: string }) =>
  `${t.serialNo} ${t.invoiceNo}`.trim();

const rowError = (
  rowNumber: number,
  message: string,
  hint: string,
): GarageReconRowError => ({
  rowNumber,
  message: `${GARAGE_RECON_INVOICE_SHEET}: ${message}`,
  hint,
  sheet: 'INVOICE',
});

const DIRECTION_BY_LABEL = new Map<string, 'IN' | 'OUT'>([
  [GARAGE_RECON_DIRECTION_LABELS.OUT.toLowerCase(), 'OUT'],
  [GARAGE_RECON_DIRECTION_LABELS.IN.toLowerCase(), 'IN'],
  ['vao', 'IN'],
  ['out', 'OUT'],
  ['in', 'IN'],
]);

const textsOf = (
  cells: GarageReconInvoiceParsedRow['cells'],
): GarageReconInvoiceTexts => ({
  direction: cells.direction ?? GARAGE_RECON_DIRECTION_LABELS.OUT,
  serialNo: cells.serialNo ?? '',
  invoiceNo: cells.invoiceNo ?? '',
  sellerTaxCode: cells.sellerTaxCode ?? '',
});

const sameTexts = (a: GarageReconInvoiceTexts, b: GarageReconInvoiceTexts) =>
  a.direction.toLowerCase() === b.direction.toLowerCase() &&
  a.serialNo.toUpperCase() === b.serialNo.toUpperCase() &&
  normalizeInvoiceNo(a.invoiceNo) === normalizeInvoiceNo(b.invoiceNo) &&
  a.sellerTaxCode === b.sellerTaxCode;

/**
 * Đọc sheet Hóa đơn so với ảnh chụp. File chỉ THÊM liên kết:
 * dòng đã gắn bị xóa khỏi file là MISSING, bị sửa là MISMATCH, cả hai chỉ để xem.
 */
export function readGarageReconInvoiceRows(input: {
  snapshot: GarageReconExportSnapshot;
  rows: GarageReconInvoiceParsedRow[] | null;
  current: GarageReconCurrent;
  /** PDV → hóa đơn đang gắn (id hóa đơn). */
  linked: Map<string, Set<string>>;
}): {
  candidates: GarageReconInvoiceCandidate[];
  changes: GarageReconChange[];
  errors: GarageReconRowError[];
} {
  const { snapshot, rows, current, linked } = input;
  const out = {
    candidates: [] as GarageReconInvoiceCandidate[],
    changes: [] as GarageReconChange[],
    errors: [] as GarageReconRowError[],
  };
  // Lô xuất trước khi có sheet, hoặc file không có sheet: bỏ qua phần hóa đơn.
  if (!rows || !snapshot.invoices) return out;
  const byKey = new Map(snapshot.invoices.map((s) => [String(s.key), s]));
  const caseByCode = new Map(
    Object.values(snapshot.cases).map((c) => [c.code.toUpperCase(), c]),
  );
  const seen = new Set<string>();
  const base = (caseId: string) => ({
    groupId: caseId,
    caseCode: snapshot.cases[caseId]?.code ?? '',
    voucherCode: null,
    draft: null,
    managementId: null,
    groupSignature: groupSignature(current, caseId),
    target: 'INVOICE' as const,
    fields: null,
  });
  for (const row of rows) {
    const { cells, rowNumber } = row;
    if (cells.rowKey !== undefined) {
      const snap = byKey.get(cells.rowKey);
      if (!snap || seen.has(cells.rowKey)) {
        out.errors.push(
          rowError(
            rowNumber,
            'Khóa dòng không hợp lệ (dòng bị chép?)',
            GARAGE_RECON_HINTS.lockedColumn,
          ),
        );
        continue;
      }
      seen.add(cells.rowKey);
      const after = textsOf(cells);
      if (!sameTexts(after, snap.texts)) {
        out.changes.push({
          ...base(snap.caseId),
          id: `invoice:mismatch:${snap.linkId}`,
          kind: 'MISMATCH',
          entityId: snap.invoiceId,
          field: 'invoice',
          before: invoiceLabel(snap.texts),
          after: invoiceLabel(after),
          current: invoiceLabel(snap.texts),
          conflict: false,
          rowNumber,
        });
      }
      continue;
    }
    const candidate = readCandidate(row, caseByCode, out.errors);
    if (candidate) out.candidates.push(candidate);
  }
  for (const snap of snapshot.invoices) {
    if (seen.has(String(snap.key))) continue;
    const stillLinked = linked.get(snap.caseId)?.has(snap.invoiceId) ?? false;
    out.changes.push({
      ...base(snap.caseId),
      id: `invoice:missing:${snap.linkId}`,
      kind: 'MISSING',
      entityId: snap.invoiceId,
      field: 'invoice',
      before: invoiceLabel(snap.texts),
      after: null,
      current: stillLinked ? invoiceLabel(snap.texts) : null,
      conflict: !stillLinked,
      rowNumber: null,
    });
  }
  return out;
}

function readCandidate(
  row: GarageReconInvoiceParsedRow,
  caseByCode: Map<string, { id: string; code: string }>,
  errors: GarageReconRowError[],
): GarageReconInvoiceCandidate | null {
  const { cells, rowNumber } = row;
  const fail = (message: string, hint: string) => {
    errors.push(rowError(rowNumber, message, hint));
    return null;
  };
  const found = caseByCode.get((cells.caseCode ?? '').toUpperCase());
  if (!cells.caseCode) return fail('Thiếu Mã PDV', GARAGE_RECON_HINTS.caseCode);
  if (!found)
    return fail(
      `Mã PDV ${cells.caseCode} không có trong file`,
      GARAGE_RECON_HINTS.caseCode,
    );
  const linkType = DIRECTION_BY_LABEL.get(
    (cells.direction ?? GARAGE_RECON_DIRECTION_LABELS.OUT).toLowerCase(),
  );
  if (!linkType)
    return fail(
      'Chiều phải là "Ra" hoặc "Vào"',
      GARAGE_RECON_HINTS.invoiceDirection,
    );
  const normalized = normalizeInvoiceNo(cells.invoiceNo);
  if (!cells.serialNo || !normalized)
    return fail(
      'Thiếu Ký hiệu hoặc Số HĐ',
      GARAGE_RECON_HINTS.invoiceMissingKey,
    );
  const tax = cells.sellerTaxCode?.replace(/\s+/g, '') || null;
  if (linkType === 'IN' && !tax) {
    return fail(
      'Hóa đơn vào phải có MST người bán',
      GARAGE_RECON_HINTS.invoiceSellerTax,
    );
  }
  return {
    rowNumber,
    caseId: found.id,
    caseCode: found.code,
    linkType,
    serialNo: cells.serialNo.trim(),
    invoiceNo: cells.invoiceNo!.trim(),
    invoiceNoNormalized: normalized,
    sellerTaxCode: tax,
    note: cells.note?.trim() || null,
  };
}

/**
 * Dòng thêm hóa đơn → LINK_ADD(INVOICE). Không thấy hoặc thấy nhiều hóa đơn, PDV đã hủy hay xóa: lỗi dòng.
 * Hóa đơn đã gắn sẵn với PDV, hoặc dòng lặp trong file: bỏ qua.
 */
export function checkGarageReconInvoiceLinks(
  candidates: GarageReconInvoiceCandidate[],
  ctx: {
    /** `invoiceLookupKey` → id các hóa đơn khớp. */
    matches: Map<string, string[]>;
    linked: Map<string, Set<string>>;
    caseStates: Map<string, GarageReconCaseState>;
    current: GarageReconCurrent;
  },
): { changes: GarageReconChange[]; errors: GarageReconRowError[] } {
  const changes: GarageReconChange[] = [];
  const errors: GarageReconRowError[] = [];
  const taken = new Set<string>();
  for (const c of candidates) {
    const label = invoiceLabel(c);
    const state = ctx.caseStates.get(c.caseId);
    if (!state || state.isDeleted || state.status === 'CANCELLED') {
      errors.push(
        rowError(
          c.rowNumber,
          `PDV ${c.caseCode} đã hủy hoặc xóa`,
          GARAGE_RECON_HINTS.caseCancelled,
        ),
      );
      continue;
    }
    const ids = ctx.matches.get(invoiceLookupKey(c)) ?? [];
    if (!ids.length) {
      errors.push(
        rowError(
          c.rowNumber,
          `Không tìm thấy hóa đơn ${label}`,
          GARAGE_RECON_HINTS.invoiceNotFound,
        ),
      );
      continue;
    }
    if (ids.length > 1) {
      errors.push(
        rowError(
          c.rowNumber,
          `Có ${ids.length} hóa đơn ${label}, hãy điền MST người bán`,
          GARAGE_RECON_HINTS.invoiceAmbiguous,
        ),
      );
      continue;
    }
    const pair = `${c.caseId}:${ids[0]}`;
    if (ctx.linked.get(c.caseId)?.has(ids[0]) || taken.has(pair)) continue;
    taken.add(pair);
    changes.push({
      id: `invoice:add:${c.rowNumber}`,
      kind: 'LINK_ADD',
      target: 'INVOICE',
      groupId: c.caseId,
      entityId: ids[0],
      field: 'invoice',
      before: null,
      after: label,
      current: null,
      conflict: false,
      rowNumber: c.rowNumber,
      fields: null,
      caseCode: c.caseCode,
      voucherCode: null,
      draft: null,
      managementId: null,
      invoiceId: ids[0],
      linkType: c.linkType,
      invoiceNote: c.note,
      groupSignature: groupSignature(ctx.current, c.caseId),
    });
  }
  return { changes, errors };
}
