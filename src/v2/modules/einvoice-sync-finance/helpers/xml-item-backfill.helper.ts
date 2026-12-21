import {
  COMPUTED_LINE_FIELDS,
  ComputedLineField,
  mergeLineOriginExtra,
  normalizeItemKey,
  readLineOrigin,
} from '@/v2/core/engines/einvoice-gdt';

import { PortalDetailItem } from './portal-detail-payload.mapper';

/** Dòng hàng đang lưu, đủ cột để biết số nào còn thiếu. */
export interface StoredInvoiceItem {
  id: string;
  lineNo?: number | null;
  description?: string | null;
  unitPrice?: string | null;
  preVatAmount?: string | null;
  vatAmount?: string | null;
  totalAmount?: string | null;
  extraData?: Record<string, unknown> | null;
}

export interface XmlItemBackfillPlan {
  updates: { id: string; patch: Record<string, unknown> }[];
  /** Dòng hàng đang lưu không khớp XML: giữ nguyên toàn bộ. */
  mismatched: boolean;
}

/**
 * Bù số còn thiếu hoặc đang tự tính cho hóa đơn đã có dòng hàng, lấy từ XML.
 * Ghép theo diễn giải và tiền trước thuế (thứ tự dòng cũ có thể khác XML).
 * Chỉ cần một dòng không khớp thì không sửa dòng nào. Số gốc đang lưu không bị ghi đè.
 */
export function planXmlItemBackfill(
  stored: StoredInvoiceItem[],
  xmlItems: PortalDetailItem[],
): XmlItemBackfillPlan {
  if (stored.length !== xmlItems.length)
    return { updates: [], mismatched: true };

  const pending = new Map<string, PortalDetailItem[]>();
  for (const item of xmlItems) {
    const key = matchKey(item);
    pending.set(key, [...(pending.get(key) ?? []), item]);
  }

  const updates: XmlItemBackfillPlan['updates'] = [];
  for (const row of stored) {
    const item = pending.get(matchKey(row))?.shift();
    if (!item) return { updates: [], mismatched: true };
    const patch = buildPatch(row, item);
    if (patch) updates.push({ id: row.id, patch });
  }
  return { updates, mismatched: false };
}

function matchKey(item: {
  description?: string | null;
  preVatAmount?: string | number | null;
}): string {
  const amount = Number(item.preVatAmount ?? 0).toFixed(2);
  return `${normalizeItemKey(item.description)}|${amount}`;
}

function buildPatch(
  row: StoredInvoiceItem,
  item: PortalDetailItem,
): Record<string, unknown> | null {
  const storedOrigin = readLineOrigin(row.extraData);
  const xmlOrigin = readLineOrigin(item.extraData);
  const patch: Record<string, unknown> = {};
  const computed: ComputedLineField[] = [];

  for (const field of COMPUTED_LINE_FIELDS) {
    const isMissing = !Number(row[field] ?? 0);
    const wasComputed = !!storedOrigin?.computedFields.includes(field);
    if (!isMissing && !wasComputed) continue;
    if (xmlOrigin?.computedFields.includes(field)) computed.push(field);
    const next = item[field];
    if (next != null && Number(next) !== Number(row[field] ?? 0))
      patch[field] = String(next);
  }

  const extraChanged =
    !storedOrigin ||
    storedOrigin.computedFields.join() !== computed.join() ||
    storedOrigin.lineKind !== xmlOrigin?.lineKind ||
    storedOrigin.vatRateLabel !== xmlOrigin?.vatRateLabel;
  if (extraChanged)
    patch.extraData = mergeLineOriginExtra(row.extraData ?? {}, {
      ...item.extraData,
      computedFields: computed,
    });
  if (row.lineNo == null && item.lineNo != null) patch.lineNo = item.lineNo;
  return Object.keys(patch).length > 0 ? patch : null;
}
