import { toSnapshotValue, type OverrideMap } from './case-override.helper';
import { KGARA_CASE_FIELD_MAP } from './kgara-case.field-map';
import { convertValue } from './kgara-field-map.engine';

/**
 * Field do ERP sở hữu (KGara không có). Projector chỉ lấy giá trị V1 khi tạo vụ việc ở v2, sau đó v2 sở hữu,
 * nên sửa ở v2 không phải sửa đè: snapshot đi theo giá trị mới và không giữ dấu override.
 */
export const CASE_ERP_FIELD_KEYS: ReadonlySet<string> = new Set([
  'classification',
  'categoryId',
  'classificationManuallyCleared',
  'excludeFromReports',
  'excludeFromDebt',
  'internalNotes',
]);

/**
 * Field chỉ V2 có, không nằm trong bảng ánh xạ KGara: ghi thẳng vào cột ở mọi nguồn phiếu,
 * không sinh snapshot hay sửa đè, sync KGara không đụng tới.
 */
export const CASE_V2_ONLY_FIELD_KEYS: readonly string[] = [
  'completionNote',
  'separateInvoiceLines',
];

/** Lấy các field chỉ V2 có từ `values` (bỏ khóa không gửi). */
export function pickV2Only(
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of CASE_V2_ONLY_FIELD_KEYS)
    if (values[key] !== undefined) out[key] = values[key];
  return out;
}

/** Ghi chú sửa chữa: cắt khoảng trắng hai đầu, rỗng thành null. */
export const normalizeCompletionNote = (value: string | null | undefined) =>
  value?.trim() || null;

const ERP_FIELDS = KGARA_CASE_FIELD_MAP.filter((e) =>
  CASE_ERP_FIELD_KEYS.has(e.to),
);

export interface CaseErpFieldWrite {
  /** Cột hiệu lực cần ghi, đã chuẩn hóa như projector; chỉ gồm field ERP được gửi. */
  values: Record<string, unknown>;
  sourceSnapshot: Record<string, unknown>;
  overrides: OverrideMap;
}

/** Hàm thuần cho phiếu đồng bộ: không đụng field khác và không sửa object đầu vào. */
export function buildErpFieldWrite(
  input: Record<string, unknown>,
  current: {
    sourceSnapshot: Record<string, unknown> | null;
    overrides: OverrideMap | null;
  },
): CaseErpFieldWrite {
  const values: Record<string, unknown> = {};
  const sourceSnapshot = { ...current.sourceSnapshot };
  const overrides: OverrideMap = { ...current.overrides };
  for (const field of ERP_FIELDS) {
    const value = convertValue(field.kind, input[field.to]);
    if (value === undefined) continue;
    values[field.to] = value;
    sourceSnapshot[field.to] = toSnapshotValue(value);
    delete overrides[field.to];
  }
  return { values, sourceSnapshot, overrides };
}
