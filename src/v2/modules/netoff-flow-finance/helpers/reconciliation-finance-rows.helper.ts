import {
  classificationOf,
  isPurposeAllowed,
} from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';
import { parseImportNumber } from '@/v2/core/engines/xlsx';
import type {
  ReconFields,
  ReconRowError,
  ReconUploadedRow,
} from '@/v2/core/engines/reconciliation';

import { RECON_COLUMNS } from './reconciliation-finance-columns';
import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';
import { squashText } from './reconciliation-finance-snapshot.helper';
import type { ReconParsedRow } from './reconciliation-finance-parse.helper';
import type {
  ReconEntity,
  ReconExportSnapshot,
  ReconField,
} from './reconciliation-finance.types';

const LOCKED_TEXT = ['date', 'description', 'counterparty'] as const;
const LOCKED_MONEY = ['moneyIn', 'moneyOut', 'netted', 'remaining'] as const;

const header = (key: string) =>
  RECON_COLUMNS.find((c) => c.key === key)?.header ?? key;

function changedLockedColumn(
  row: ReconParsedRow,
  entity: ReconEntity,
): string | null {
  for (const key of LOCKED_TEXT) {
    const value = row.cells[key];
    if (
      value !== undefined &&
      squashText(value) !== squashText(entity.locked[key])
    ) {
      return header(key);
    }
  }
  for (const key of LOCKED_MONEY) {
    const value = row.cells[key];
    if (value === undefined) continue;
    const number = parseImportNumber(value);
    if (number === null || Math.abs(number - entity.locked[key]) > 0.005) {
      return header(key);
    }
  }
  return null;
}

const codeOf = <T extends string>(
  labels: Record<T, string>,
  text: string,
  allowed?: readonly T[],
): T | undefined =>
  (allowed ?? (Object.keys(labels) as T[])).find((c) => labels[c] === text);

interface FieldContext {
  snapshot: ReconExportSnapshot;
  entity: ReconEntity;
  original: ReconFields;
  row: ReconParsedRow;
  inserted: boolean;
}

/** Chữ trong ô nhãn → giá trị hệ thống. Ô không đổi giữ giá trị ảnh chụp; lỗi thì trả thông báo. */
function readFields(ctx: FieldContext): ReconFields | string {
  const { snapshot, entity, original, row, inserted } = ctx;
  const column: Record<ReconField, keyof ReconParsedRow['cells']> = {
    partnerId: 'partner',
    classification: 'classification',
    purpose: 'purpose',
    branchIds: 'branch',
    note: 'note',
  };
  const fields: ReconFields = {};
  for (const [field, cell] of Object.entries(column) as [
    ReconField,
    keyof ReconParsedRow['cells'],
  ][]) {
    const text = squashText(row.cells[cell]);
    if (text === squashText(entity.texts[field]) || (inserted && !text)) {
      fields[field] = original[field] ?? null;
      continue;
    }
    if (!text) {
      fields[field] = null;
      continue;
    }
    let value: string | undefined;
    if (field === 'note') value = String(row.cells[cell]).trim();
    else if (field === 'partnerId') value = snapshot.partners[text];
    else if (field === 'branchIds') value = snapshot.branches[text];
    else if (field === 'classification') {
      value = codeOf(RECON_CLASSIFICATION_LABELS, text);
    } else value = codeOf(RECON_PURPOSE_LABELS, text);
    if (value === undefined) {
      return `${header(cell)}: "${text}" không có trong danh sách`;
    }
    fields[field] = value;
  }
  // Nhóm suy ra từ mục đích (B03): cột Phân loại chỉ còn để xem.
  const derived = classificationOf(fields.purpose);
  if (derived) fields.classification = derived;
  if (
    fields.purpose &&
    !isPurposeAllowed(
      fields.classification as never,
      fields.purpose as never,
    ) &&
    (fields.purpose !== (original.purpose ?? null) ||
      fields.classification !== (original.classification ?? null))
  ) {
    return 'Mục đích không thuộc Phân loại đã chọn';
  }
  return fields;
}

export interface ReconReadInput {
  parsed: ReconParsedRow[];
  snapshot: ReconExportSnapshot;
  /** `${chiều}|${ký hiệu-số}` → id, cho hóa đơn gõ tay ngoài dropdown. */
  typedInvoices: Map<string, string>;
}

/** Khớp dòng file với ảnh chụp bằng ID lưu ở server; sửa cột khóa thì loại cả dòng. */
export function readReconciliationRows(input: ReconReadInput): {
  rows: ReconUploadedRow[];
  errors: ReconRowError[];
} {
  const { parsed, snapshot, typedInvoices } = input;
  const byCode = new Map(
    Object.values(snapshot.entities).map((e) => [e.locked.code, e]),
  );
  const rows: ReconUploadedRow[] = [];
  const errors: ReconRowError[] = [];
  for (const row of parsed) {
    const fail = (message: string) =>
      errors.push({ rowNumber: row.rowNumber, message });
    const entity = byCode.get(squashText(row.cells.code));
    if (!entity) {
      fail('Mã dòng tiền không có trong file đã tải');
      continue;
    }
    const locked = changedLockedColumn(row, entity);
    if (locked) {
      fail(`Cột "${locked}" bị sửa, dòng này không được áp`);
      continue;
    }
    const keyed = snapshot.rows.find(
      (s) => s.key === Number(row.cells.rowKey) && s.entityId === entity.id,
    );
    const original = snapshot.rows.find((s) => s.entityId === entity.id)!;
    const fields = readFields({
      snapshot,
      entity,
      original: original.fields,
      row,
      inserted: !keyed,
    });
    if (typeof fields === 'string') {
      fail(fields);
      continue;
    }
    const label = squashText(row.cells.invoice);
    let linkId: string | null = null;
    if (label) {
      const known = snapshot.invoices[label];
      linkId =
        known?.direction === entity.direction
          ? known.id
          : (typedInvoices.get(`${entity.direction}|${label}`) ?? null);
      if (!linkId) {
        fail(`Không tìm thấy hóa đơn "${label}" đúng chiều thu/chi`);
        continue;
      }
    }
    const raw = row.cells.amount;
    const amount = raw === undefined ? null : parseImportNumber(raw);
    if (raw !== undefined && amount === null) {
      fail(`Số tiền cấn trừ "${raw}" không phải số`);
      continue;
    }
    rows.push({
      rowNumber: row.rowNumber,
      key: keyed?.key ?? null,
      entityId: entity.id,
      linkId,
      amount,
      note: squashText(row.cells.netNote) || null,
      fields,
    });
  }
  return { rows, errors };
}
