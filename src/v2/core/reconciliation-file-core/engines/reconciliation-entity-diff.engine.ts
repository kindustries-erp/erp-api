import type {
  ReconCreateRow,
  ReconEntityChange,
  ReconEntityCurrent,
  ReconEntityRow,
  ReconEntitySnapshot,
  ReconFields,
} from '../contracts/reconciliation-file-core.contract';

interface Input {
  snapshot: ReconEntitySnapshot[];
  uploaded: ReconEntityRow[];
  creates: ReconCreateRow[];
  current: ReconEntityCurrent;
}

const norm = (value: string | null | undefined) => value ?? null;

function sameFields(a: ReconFields, b: ReconFields): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => norm(a[k]) === norm(b[k]));
}

/** Nhóm có thực thể thêm, mất hoặc đổi giá trị so với ảnh chụp. */
function changedGroups(input: Input): Set<string> {
  const changed = new Set<string>();
  const before = new Map<string, ReconEntitySnapshot[]>();
  for (const s of input.snapshot) {
    before.set(s.groupId, [...(before.get(s.groupId) ?? []), s]);
  }
  for (const [groupId, ids] of input.current.groups) {
    const was = before.get(groupId) ?? [];
    if (ids.some((id) => !was.some((s) => s.entityId === id))) {
      changed.add(groupId);
    }
  }
  for (const s of input.snapshot) {
    const now = input.current.entities.get(s.entityId);
    if (!now || !sameFields(now, s.fields)) changed.add(s.groupId);
  }
  return changed;
}

/**
 * So ba chiều theo thực thể (thuần): ảnh chụp lúc tải, dòng trong file, giá trị hiện tại.
 * - Dòng mới → `CREATE` (xung đột nếu nhóm đã đổi sau lúc tải).
 * - Ô của thực thể có sẵn khác ảnh chụp → `MISMATCH` từng ô (xung đột nếu ô đó đã đổi trên hệ thống).
 * - Thực thể có trong ảnh chụp nhưng file xóa dòng → `MISSING` (xung đột nếu hệ thống cũng đã mất).
 * Thứ tự kết quả: theo thứ tự dòng file, `MISSING` ở cuối.
 */
export function diffEntityRows(input: Input): ReconEntityChange[] {
  const groups = changedGroups(input);
  const byId = new Map(input.snapshot.map((s) => [s.entityId, s]));
  const seen = new Set<string>();
  const changes: ReconEntityChange[] = [];
  const rows = [
    ...input.uploaded.map((row) => ({ row, create: false as const })),
    ...input.creates.map((row) => ({ row, create: true as const })),
  ].sort((a, b) => a.row.rowNumber - b.row.rowNumber);

  for (const item of rows) {
    if (item.create) {
      const row = item.row;
      changes.push({
        id: `create:${row.rowNumber}`,
        kind: 'CREATE',
        groupId: row.groupId,
        entityId: null,
        field: null,
        before: null,
        after: null,
        current: null,
        conflict: groups.has(row.groupId),
        rowNumber: row.rowNumber,
        fields: row.fields,
      });
      continue;
    }
    const row = item.row;
    const snap = byId.get(row.entityId);
    if (!snap) continue;
    seen.add(row.entityId);
    const now = input.current.entities.get(row.entityId);
    const keys = new Set([
      ...Object.keys(snap.fields),
      ...Object.keys(row.fields),
    ]);
    for (const field of keys) {
      const before = norm(snap.fields[field]);
      const after = norm(row.fields[field]);
      if (before === after) continue;
      const current = now ? norm(now[field]) : null;
      changes.push({
        id: `mismatch:${row.entityId}:${field}`,
        kind: 'MISMATCH',
        groupId: snap.groupId,
        entityId: row.entityId,
        field,
        before,
        after,
        current,
        conflict: !now || current !== before,
        rowNumber: row.rowNumber,
        fields: null,
      });
    }
  }
  for (const snap of input.snapshot) {
    if (seen.has(snap.entityId)) continue;
    const exists = input.current.entities.has(snap.entityId);
    changes.push({
      id: `missing:${snap.entityId}`,
      kind: 'MISSING',
      groupId: snap.groupId,
      entityId: snap.entityId,
      field: null,
      before: 'present',
      after: null,
      current: exists ? 'present' : null,
      conflict: !exists,
      rowNumber: null,
      fields: null,
    });
  }
  return changes;
}
