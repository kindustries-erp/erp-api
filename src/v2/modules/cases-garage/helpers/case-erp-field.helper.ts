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
