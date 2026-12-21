import type { ReconFields } from '@/v2/core/engines/reconciliation';

import type { ReconSheetRow } from './reconciliation-finance-columns';
import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';
import type {
  ReconExportSnapshot,
  ReconField,
  ReconInvoiceRow,
  ReconOptionRow,
  ReconPairRow,
  ReconSourceRow,
} from './reconciliation-finance.types';

export const squashText = (value: string | number | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

export function toReconFields(row: ReconSourceRow): ReconFields {
  return {
    partnerId: row.partner_id,
    classification: row.classification,
    purpose: row.purpose,
    branchIds: row.branch_ids.join(',') || null,
    note: row.note?.trim() || null,
  };
}

/** Nhãn dropdown phải duy nhất: trùng thì thêm " (2)", " (3)". */
function uniqueLabels<T>(rows: T[], label: (row: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    const base = squashText(label(row));
    let next = base;
    for (let i = 2; map.has(next); i++) next = `${base} (${i})`;
    map.set(next, row);
  }
  return map;
}

export function invoiceLabel(row: ReconInvoiceRow): string {
  return [
    row.code,
    row.partner_name,
    `còn ${Math.round(row.remaining).toLocaleString('vi-VN')}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface ReconSnapshotInput {
  sources: ReconSourceRow[];
  pairs: ReconPairRow[];
  invoices: ReconInvoiceRow[];
  partners: ReconOptionRow[];
  branches: ReconOptionRow[];
}

/** Ảnh chụp + các dòng và danh mục để ghi ra file. */
export function buildReconSnapshot(input: ReconSnapshotInput) {
  const invoices = uniqueLabels(input.invoices, invoiceLabel);
  const partners = uniqueLabels(input.partners, (p) => p.label);
  const branches = uniqueLabels(input.branches, (b) => b.label);
  const invoiceById = new Map([...invoices].map(([label, i]) => [i.id, label]));
  const partnerById = new Map([...partners].map(([label, p]) => [p.id, label]));
  const branchById = new Map([...branches].map(([label, b]) => [b.id, label]));

  const snapshot: ReconExportSnapshot = {
    rows: [],
    entities: {},
    invoices: Object.fromEntries(
      [...invoices].map(([label, i]) => [
        label,
        { id: i.id, direction: i.cash_direction },
      ]),
    ),
    partners: Object.fromEntries([...partners].map(([l, p]) => [l, p.id])),
    branches: Object.fromEntries([...branches].map(([l, b]) => [l, b.id])),
  };
  const sheet: ReconSheetRow[] = [];
  for (const source of input.sources) {
    const pairs = input.pairs.filter((p) => p.source_id === source.id);
    const netted =
      pairs.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100;
    const moneyIn = Number(source.money_in);
    const moneyOut = Number(source.money_out);
    const total = moneyIn || moneyOut;
    const texts: Record<ReconField, string> = {
      partnerId: partnerById.get(source.partner_id ?? '') ?? '',
      classification:
        RECON_CLASSIFICATION_LABELS[
          source.classification as keyof typeof RECON_CLASSIFICATION_LABELS
        ] ?? '',
      purpose:
        RECON_PURPOSE_LABELS[
          source.purpose as keyof typeof RECON_PURPOSE_LABELS
        ] ?? '',
      branchIds: source.branch_ids
        .map((id) => branchById.get(id) ?? '')
        .filter(Boolean)
        .join(', '),
      note: source.note?.trim() ?? '',
    };
    const locked = {
      code: source.code,
      date: source.date,
      description: source.description,
      counterparty: source.counterparty,
      moneyIn,
      moneyOut,
      netted,
      remaining: Math.round((total - netted) * 100) / 100,
    };
    snapshot.entities[source.id] = {
      id: source.id,
      direction: moneyOut > 0 ? 'OUT' : 'IN',
      locked,
      texts,
    };
    const fields = toReconFields(source);
    for (const pair of pairs.length ? pairs : [null]) {
      const key = snapshot.rows.length + 1;
      snapshot.rows.push({
        key,
        entityId: source.id,
        linkId: pair?.target_id ?? null,
        amount: pair ? pair.amount : null,
        fields,
      });
      sheet.push({
        ...locked,
        invoice: pair ? (invoiceById.get(pair.target_id) ?? '') : '',
        amount: pair ? pair.amount : null,
        netNote: pair?.note ?? '',
        partner: texts.partnerId,
        classification: texts.classification,
        purpose: texts.purpose,
        branch: texts.branchIds,
        note: texts.note,
        rowKey: key,
      });
    }
  }
  const byDirection = (direction: 'IN' | 'OUT') =>
    [...invoices]
      .filter(([, i]) => i.cash_direction === direction)
      .map(([label]) => label);
  return {
    snapshot,
    sheet,
    lists: {
      invoices: { IN: byDirection('IN'), OUT: byDirection('OUT') },
      partners: [...partners.keys()],
      branches: [...branches.keys()],
    },
  };
}
