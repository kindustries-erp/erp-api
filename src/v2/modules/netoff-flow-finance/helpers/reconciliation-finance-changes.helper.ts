import type { NetoffCommand } from '@/v2/core/flows/netoff';
import {
  reconLinkKey,
  type ReconChange,
  type ReconCurrent,
} from '@/v2/core/engines/reconciliation';

import { INVOICE_TARGET_TYPE } from '../adapters/invoice-netoff-target.adapter';
import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';
import type {
  ReconExportSnapshot,
  ReconPairRow,
  ReconStoredChange,
} from './reconciliation-finance.types';

const invert = (map: Record<string, string>) =>
  new Map(Object.entries(map).map(([label, id]) => [id, label]));

/** Chữ hiển thị theo id, để đọc được thay đổi ở màn xem trước và lịch sử. */
export interface ReconNames {
  entity: (id: string) => string | undefined;
  invoices: ReadonlyMap<string, string>;
  partners: ReadonlyMap<string, string>;
  branches: ReadonlyMap<string, string>;
}

/** Tên lấy từ ảnh chụp của file đã tải. */
export function describeChanges(
  changes: ReconChange[],
  snapshot: ReconExportSnapshot,
  typedInvoices: Map<string, string>,
): ReconStoredChange[] {
  const invoices = new Map<string, string>();
  typedInvoices.forEach((id, key) => invoices.set(id, key.split('|')[1]));
  Object.entries(snapshot.invoices).forEach(([label, i]) =>
    invoices.set(i.id, label),
  );
  return describeWith(changes, {
    entity: (id) => snapshot.entities[id]?.locked.code,
    invoices,
    partners: invert(snapshot.partners),
    branches: invert(snapshot.branches),
  });
}

/** Thêm mã dòng tiền, mã hóa đơn và chữ hiển thị cho từng thay đổi. */
export function describeWith(
  changes: ReconChange[],
  names: ReconNames,
): ReconStoredChange[] {
  const { invoices, partners, branches } = names;
  const text = (field: string | null, value: string | null): string | null => {
    if (value === null || field === null) return null;
    if (field === 'partnerId') return partners.get(value) ?? value;
    if (field === 'branchIds') {
      return value
        .split(',')
        .map((id) => branches.get(id) ?? id)
        .join(', ');
    }
    if (field === 'classification') {
      return (
        (RECON_CLASSIFICATION_LABELS as Record<string, string>)[value] ?? value
      );
    }
    if (field === 'purpose') {
      return (RECON_PURPOSE_LABELS as Record<string, string>)[value] ?? value;
    }
    return value;
  };
  return changes.map((c) => ({
    ...c,
    entityCode: names.entity(c.entityId) ?? c.entityId,
    linkCode: c.linkId ? (invoices.get(c.linkId) ?? c.linkId) : null,
    beforeLabel: text(c.field, c.before),
    afterLabel: text(c.field, c.after),
    currentLabel: text(c.field, c.current),
  }));
}

/** Giá trị hệ thống hiện tại của đúng ô mà thay đổi nhắm tới. */
export function currentValueOf(
  change: ReconChange,
  current: ReconCurrent,
): string | null {
  if (change.kind === 'FIELD') {
    return current.fields.get(change.entityId)?.[change.field!] ?? null;
  }
  const key = reconLinkKey(change.entityId, change.linkId!);
  return (current.links.get(key) ?? 0).toFixed(2);
}

/**
 * Thay đổi cấn trừ → lệnh của lõi: đảo toàn bộ phân bổ đang có của cặp, ghi lại số mới.
 * `target` cho biết số cần đặt của mỗi thay đổi.
 */
export function toNetoffCommand(
  changes: ReconChange[],
  pairs: Map<string, ReconPairRow>,
  target: (change: ReconChange) => number,
): NetoffCommand {
  const command: NetoffCommand = { lines: [], reversalIds: [] };
  for (const change of changes) {
    if (change.kind === 'FIELD') continue;
    const pair = pairs.get(reconLinkKey(change.entityId, change.linkId!));
    command.reversalIds.push(...(pair?.ids ?? []));
    const amount = target(change);
    if (amount > 0) {
      command.lines.push({
        sourceId: change.entityId,
        targetType: INVOICE_TARGET_TYPE,
        targetId: change.linkId!,
        amount,
        note: change.note,
      });
    }
  }
  return command;
}

/** Thay đổi nhãn gom theo dòng tiền → DTO sửa của dòng tiền. */
export function toLabelPatches(
  changes: ReconChange[],
  target: (change: ReconChange) => string | null,
): Map<string, Record<string, unknown>> {
  const patches = new Map<string, Record<string, unknown>>();
  const key: Record<string, string> = {
    partnerId: 'partnerId',
    classification: 'cashflowClassification',
    purpose: 'cashflowPurpose',
    branchIds: 'branchIds',
    note: 'note',
  };
  for (const change of changes) {
    if (change.kind !== 'FIELD') continue;
    const value = target(change);
    const patch = patches.get(change.entityId) ?? {};
    patch[key[change.field!]] =
      change.field === 'branchIds' ? (value ? value.split(',') : []) : value;
    patches.set(change.entityId, patch);
  }
  return patches;
}
