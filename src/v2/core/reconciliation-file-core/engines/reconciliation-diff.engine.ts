import type {
  ReconChange,
  ReconChangeKind,
  ReconCurrent,
  ReconDiff,
  ReconRowError,
  ReconSnapshotRow,
  ReconUploadedRow,
} from '../contracts/reconciliation-file-core.contract';

const cents = (value: number) => Math.round(value * 100);
const money = (value: number) => (cents(value) / 100).toFixed(2);
export const reconLinkKey = (entityId: string, linkId: string) =>
  `${entityId}|${linkId}`;

const validAmount = (value: number) =>
  Number.isFinite(value) &&
  value >= 0 &&
  Math.abs(value * 100 - cents(value)) < 1e-6;

interface Input {
  snapshot: ReconSnapshotRow[];
  uploaded: ReconUploadedRow[];
  current: ReconCurrent;
}

/**
 * So ba chiều (thuần). Chỉ lấy ô người dùng đã đổi so với ảnh chụp; ô không đổi không ghi đè số
 * mới hơn. Xóa cả dòng trong file thì bỏ qua; gỡ khoản gắn = để trống/đổi ô hóa đơn hoặc nhập 0.
 */
export function diffReconciliation(input: Input): ReconDiff {
  const errors: ReconRowError[] = [];
  const changes: ReconChange[] = [];
  diffLinks(input, changes, errors);
  diffFields(input, changes, errors);
  return { changes, errors };
}

function linkChange(
  kind: ReconChangeKind,
  entityId: string,
  linkId: string,
  values: { before: number; after: number; current: number },
  row: { rowNumber: number | null; note: string | null },
): ReconChange | null {
  if (cents(values.current) === cents(values.after)) return null;
  return {
    id: `link:${entityId}:${linkId}`,
    kind,
    entityId,
    linkId,
    field: null,
    before: money(values.before),
    after: money(values.after),
    current: money(values.current),
    conflict: cents(values.current) !== cents(values.before),
    rowNumber: row.rowNumber,
    note: row.note,
  };
}

function diffLinks(
  { snapshot, uploaded, current }: Input,
  changes: ReconChange[],
  errors: ReconRowError[],
): void {
  const wanted = new Map<string, ReconUploadedRow>();
  for (const row of uploaded) {
    if (!row.linkId) {
      if (row.amount) {
        errors.push({
          rowNumber: row.rowNumber,
          message: 'Có số tiền cấn nhưng chưa chọn hóa đơn',
        });
      }
      continue;
    }
    const key = reconLinkKey(row.entityId, row.linkId);
    if (wanted.has(key)) {
      errors.push({
        rowNumber: row.rowNumber,
        message: 'Trùng hóa đơn trên cùng một dòng tiền',
      });
      continue;
    }
    wanted.set(key, row);
    if (row.amount === null || !validAmount(row.amount)) {
      errors.push({
        rowNumber: row.rowNumber,
        message: 'Nhập số tiền cấn (0 để gỡ), tối đa 2 số lẻ',
      });
    }
  }
  const usable = (row: ReconUploadedRow) =>
    row.amount !== null && validAmount(row.amount);
  const known = new Set<string>();
  const push = (change: ReconChange | null) => {
    if (change) changes.push(change);
  };

  for (const snap of snapshot) {
    if (!snap.linkId) continue;
    const key = reconLinkKey(snap.entityId, snap.linkId);
    known.add(key);
    const before = snap.amount ?? 0;
    const now = current.links.get(key) ?? 0;
    const row = wanted.get(key);
    if (row) {
      if (!usable(row) || cents(row.amount!) === cents(before)) continue;
      push(
        linkChange(
          row.amount ? 'LINK_CHANGE' : 'LINK_REMOVE',
          snap.entityId,
          snap.linkId,
          { before, after: row.amount!, current: now },
          row,
        ),
      );
      continue;
    }
    // Dòng gốc còn trong file nhưng ô hóa đơn đã trống hoặc đổi sang hóa đơn khác.
    const kept = uploaded.find(
      (r) => r.key === snap.key && r.entityId === snap.entityId,
    );
    if (!kept) continue;
    push(
      linkChange(
        'LINK_REMOVE',
        snap.entityId,
        snap.linkId,
        { before, after: 0, current: now },
        { rowNumber: kept.rowNumber, note: null },
      ),
    );
  }

  for (const [key, row] of wanted) {
    if (known.has(key) || !usable(row) || !row.amount) continue;
    push(
      linkChange(
        'LINK_ADD',
        row.entityId,
        row.linkId!,
        { before: 0, after: row.amount, current: current.links.get(key) ?? 0 },
        row,
      ),
    );
  }
}

function diffFields(
  { snapshot, uploaded, current }: Input,
  changes: ReconChange[],
  errors: ReconRowError[],
): void {
  const original = new Map<string, ReconSnapshotRow>();
  snapshot.forEach((s) => {
    if (!original.has(s.entityId)) original.set(s.entityId, s);
  });
  const wanted = new Map<
    string,
    { row: ReconUploadedRow; field: string; value: string | null }
  >();
  for (const row of uploaded) {
    const snap = original.get(row.entityId);
    if (!snap) continue;
    for (const [field, value] of Object.entries(row.fields)) {
      if (value === (snap.fields[field] ?? null)) continue;
      const id = `field:${row.entityId}:${field}`;
      const seen = wanted.get(id);
      if (seen && seen.value !== value) {
        errors.push({
          rowNumber: row.rowNumber,
          message: `Cùng một dòng tiền nhưng cột ${field} có hai giá trị khác nhau`,
        });
        continue;
      }
      wanted.set(id, { row, field, value });
    }
  }
  for (const [id, { row, field, value }] of wanted) {
    const before = original.get(row.entityId)!.fields[field] ?? null;
    const now = current.fields.get(row.entityId)?.[field] ?? null;
    if (now === value) continue;
    changes.push({
      id,
      kind: 'FIELD',
      entityId: row.entityId,
      linkId: null,
      field,
      before,
      after: value,
      current: now,
      conflict: now !== before,
      rowNumber: row.rowNumber,
      note: null,
    });
  }
}
