import type { NetoffCommand } from '@/v2/core/flows/netoff';
import {
  reconLinkKey,
  type ReconChange,
  type ReconCurrent,
} from '@/v2/core/engines/reconciliation';

import { INVOICE_TARGET_TYPE } from '../adapters/invoice-netoff-target.adapter';
import {
  type FinanceWebInvoiceField,
  isInvoiceField,
} from './reconciliation-finance-web.types';
import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';
import type {
  ReconPairRow,
  ReconStoredChange,
} from './reconciliation-finance.types';

/** Chữ hiển thị theo id, để đọc được thay đổi ở màn xem trước và lịch sử. */
export interface ReconNames {
  entity: (id: string) => string | undefined;
  invoices: ReadonlyMap<string, string>;
  partners: ReadonlyMap<string, string>;
  branches: ReadonlyMap<string, string>;
  /** Mục đích hóa đơn. */
  invoicePurposes: ReadonlyMap<string, string>;
}

/** Thêm mã dòng tiền, mã hóa đơn và chữ hiển thị cho từng thay đổi. */
export function describeWith(
  changes: ReconChange[],
  names: ReconNames,
): ReconStoredChange[] {
  const { invoices, partners, branches, invoicePurposes } = names;
  const text = (field: string | null, value: string | null): string | null => {
    if (value === null || field === null) return null;
    if (field === 'partnerId') return partners.get(value) ?? value;
    if (field === 'invoicePurpose') return invoicePurposes.get(value) ?? value;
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
    entityCode:
      (isInvoiceField(c.field)
        ? invoices.get(c.entityId)
        : names.entity(c.entityId)) ?? c.entityId,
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
    if (change.kind !== 'FIELD' || isInvoiceField(change.field)) continue;
    const value = target(change);
    const patch = patches.get(change.entityId) ?? {};
    patch[key[change.field!]] =
      change.field === 'branchIds' ? (value ? value.split(',') : []) : value;
    patches.set(change.entityId, patch);
  }
  return patches;
}

const INVOICE_COLUMNS = {
  invoicePurpose: 'categoryId',
  invoiceNote: 'notes',
} as const satisfies Record<FinanceWebInvoiceField, string>;

/** Thay đổi nhãn gom theo hóa đơn → cột của hóa đơn. */
export function toInvoicePatches(
  changes: ReconChange[],
  target: (change: ReconChange) => string | null,
): Map<string, { categoryId?: string | null; notes?: string | null }> {
  const patches = new Map<
    string,
    { categoryId?: string | null; notes?: string | null }
  >();
  for (const change of changes) {
    if (!isInvoiceField(change.field)) continue;
    patches.set(change.entityId, {
      ...patches.get(change.entityId),
      [INVOICE_COLUMNS[change.field]]: target(change),
    });
  }
  return patches;
}
