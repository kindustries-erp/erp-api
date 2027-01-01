import {
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_BROKER_COMMISSION,
} from '../../rules/cashflow-payment.rules';
import {
  GARAGE_PAYMENT_CONTENTS,
  GARAGE_PAYMENT_METHODS,
  GARAGE_RECEIPT_CONTENTS,
} from '../../rules/cashflow-catalog';
import type { VoucherDebtPartyType } from '../../helpers/voucher-debt-lines.rules';
import { parseImportNumber } from '@/v2/core/engines/xlsx';

import {
  groupSignature,
  reconEntityKey,
  textsToFields,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
} from './reconciliation-garage-changes.helper';
import { RECONCILIATION_GARAGE_HINTS } from './reconciliation-garage-hints';
import { codeOfLabel } from './reconciliation-garage-labels';
import {
  toVnDay,
  type ReconciliationGarageDraft,
  type ReconciliationGarageRowError,
} from './reconciliation-garage-rows.helper';
import type {
  WorkParsedRow,
  WorkReadKey,
} from './reconciliation-garage-work-parse.helper';
import {
  isReceivableCategory,
  WORK_CATEGORY_LABELS,
  type WorkCategory,
  type WorkDebt,
  type WorkSnapshot,
  type WorkSnapshotRow,
} from './reconciliation-garage-work.types';
import type { ReconciliationGarageExportSnapshot } from './reconciliation-garage.types';

/** Hóa đơn người dùng vừa điền vào một hạng mục, chờ tra trong hệ thống. */
export interface WorkInvoiceRequest {
  rowNumber: number;
  caseId: string;
  caseCode: string;
  category: WorkCategory;
  debt: WorkDebt | null;
  /** Mã hóa đơn mới; rỗng là chỉ gỡ hóa đơn cũ. */
  code: string;
  /** Hóa đơn đang ở ô, phải gỡ trước. */
  replaces?: { invoiceId: string; code: string };
}

export interface WorkReadResult {
  /** Phiếu mới, gắn sao kê (chưa kiểm với hệ thống) và các ô sửa chỉ để xem. */
  changes: ReconciliationGarageChange[];
  invoices: WorkInvoiceRequest[];
  errors: ReconciliationGarageRowError[];
}

const H = RECONCILIATION_GARAGE_HINTS;
const TOLERANCE = 1;

const CONTENT: Record<string, string> = {
  CUSTOMER: GARAGE_RECEIPT_CONTENTS[0],
  INSURER: GARAGE_RECEIPT_CONTENTS[2],
  SUPPLIER: GARAGE_PAYMENT_CONTENTS.find((c) => c.startsWith('9.'))!,
  COMMISSION_BROKER: PAYMENT_CONTENT_BROKER_COMMISSION,
  COMMISSION_ASSESSOR: PAYMENT_CONTENT_ASSESSOR_COMMISSION,
};

const text = (row: WorkParsedRow, key: WorkReadKey) =>
  String(row.cells[key] ?? '').trim();
const sameText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/** PDV có phiếu thu chi thêm, sửa hoặc mất sau khi tải file. */
export function changedSinceExport(
  snapshot: ReconciliationGarageExportSnapshot,
  current: ReconciliationGarageCurrent,
): Set<string> {
  const print = (fields: ReturnType<typeof textsToFields>) =>
    Object.keys(fields)
      .sort()
      .map((k) => `${k}=${fields[k] ?? ''}`)
      .join('|');
  const before = new Map<string, Map<string, string>>();
  for (const r of snapshot.rows) {
    if (!r.voucherId || !r.texts) continue;
    const own = before.get(r.caseId) ?? new Map<string, string>();
    own.set(
      reconEntityKey(r.caseId, r.voucherId),
      print(textsToFields(r.texts)),
    );
    before.set(r.caseId, own);
  }
  return new Set(
    Object.keys(snapshot.cases).filter((caseId) => {
      const old = before.get(caseId) ?? new Map<string, string>();
      const keys = current.groups.get(caseId) ?? [];
      return (
        keys.length !== old.size ||
        keys.some((key) => {
          const texts = current.vouchers.get(key);
          return !texts || old.get(key) !== print(textsToFields(texts));
        })
      );
    }),
  );
}

interface Target {
  caseId: string;
  caseCode: string;
  category: WorkCategory;
  party: string;
  debt: WorkDebt | null;
}

/** Phiếu, hạng mục, khoản nợ mà hàng mới nói tới. */
function resolveTarget(
  row: WorkParsedRow,
  work: WorkSnapshot,
  caseIds: Map<string, string>,
): Target | { message: string; hint: string } {
  const code = text(row, 'caseCode');
  const caseId = caseIds.get(code.toLowerCase());
  if (!code) return { message: 'Thiếu Mã PDV', hint: H.caseCode };
  if (!caseId) {
    return {
      message: `Mã PDV "${code}" không có trong kỳ đang đối soát`,
      hint: H.caseCode,
    };
  }
  const category = codeOfLabel(WORK_CATEGORY_LABELS, text(row, 'category'));
  if (!category) {
    return { message: 'Chọn Hạng mục trong danh sách', hint: H.workParty };
  }
  const party = text(row, 'party');
  const debts = work.debts.filter(
    (d) => d.caseId === caseId && d.category === category,
  );
  const debt =
    debts.find((d) => sameText(d.party, party)) ??
    (!party && debts.length === 1 ? debts[0] : null);
  if (!debt && debts.length) {
    return {
      message: party
        ? `Đối tượng "${party}" không có trong ${WORK_CATEGORY_LABELS[category].toLowerCase()} của phiếu`
        : 'Phiếu có nhiều đối tượng ở hạng mục này, hãy điền Đối tượng',
      hint: H.workParty,
    };
  }
  return {
    caseId,
    caseCode: code,
    category,
    party: debt?.party ?? party,
    debt,
  };
}

const LOCKED: { key: WorkReadKey; label: string }[] = [
  { key: 'caseCode', label: 'Mã PDV' },
  { key: 'category', label: 'Hạng mục' },
  { key: 'party', label: 'Đối tượng' },
];

function snapshotText(snap: WorkSnapshotRow, key: WorkReadKey): string {
  if (key === 'category') return WORK_CATEGORY_LABELS[snap.category];
  return String(snap[key as 'caseCode' | 'party'] ?? '');
}

/** Ba ô "phiếu mới" thành phiếu nháp; chuỗi trả về là lỗi. */
function readNewVoucher(
  row: WorkParsedRow,
  target: Target,
  exportedNote: string,
): ReconciliationGarageDraft | string {
  const raw = row.cells.newAmount;
  const amount = raw === undefined ? null : parseImportNumber(raw);
  if (amount === null || amount <= 0) {
    return 'Số tiền (phiếu mới): nhập số lớn hơn 0';
  }
  const transDate =
    row.cells.newDate === undefined ? null : toVnDay(row.cells.newDate);
  if (!transDate) return 'Ngày (phiếu mới): thiếu hoặc không hợp lệ';
  const method = GARAGE_PAYMENT_METHODS.find((m) =>
    sameText(m, text(row, 'newMethod')),
  );
  if (!method) return 'Phương thức (phiếu mới): chọn trong danh sách';
  const { debt, category } = target;
  const isIn = isReceivableCategory(category);
  const partyType =
    debt?.partyType ??
    (category === 'COMMISSION' ? 'COMMISSION_BROKER' : category);
  const note = text(row, 'note');
  return {
    voucherType: isIn ? 'RECEIPT' : 'PAYMENT',
    transDate,
    payerType: isIn ? (category === 'INSURER' ? 'BH' : 'KH') : null,
    partnerName: target.party || null,
    amount: Math.round(amount * 100) / 100,
    paymentMethod: method,
    managementCode: text(row, 'statementCode') || null,
    paymentContent: CONTENT[partyType] ?? CONTENT.SUPPLIER,
    status: 'PAID',
    note: note && note !== exportedNote ? note : null,
    ...(debt
      ? {
          debtLine: {
            debtId: debt.id,
            partyType: debt.partyType as VoucherDebtPartyType,
            partyKey: debt.partyKey,
          },
        }
      : {}),
  };
}

/**
 * So sheet Đối soát với lúc tải file. File chỉ THÊM: phiếu mới từ ba ô "phiếu mới", sao kê cho phiếu chưa gắn, hóa đơn
 * cho hạng mục. Ô có sẵn bị sửa hoặc xóa chỉ để xem; trên web (`canEditLinks`) ô sao kê, hóa đơn có sẵn đổi và gỡ được. Hàng chép thêm (trùng khóa dòng) tính là hàng mới.
 */
export function readWorkRows(input: {
  snapshot: ReconciliationGarageExportSnapshot & { work: WorkSnapshot };
  rows: WorkParsedRow[];
  current: ReconciliationGarageCurrent;
  canEditLinks?: boolean;
}): WorkReadResult {
  const { snapshot, rows, current, canEditLinks = false } = input;
  const { work } = snapshot;
  const out: WorkReadResult = { changes: [], invoices: [], errors: [] };
  const byKey = new Map(work.rows.map((r) => [r.key, r]));
  const caseIds = new Map(
    Object.entries(work.caseCodes).map(([code, id]) => [
      code.toLowerCase(),
      id,
    ]),
  );
  const stale = changedSinceExport(snapshot, current);
  const used = new Set<number>();
  /** Chứng từ đã có ở cùng hạng mục lúc tải file: điền lại thì không phải là thêm. */
  const known = (t: Target, pick: (r: WorkSnapshotRow) => string | null) =>
    work.rows.filter(
      (r) =>
        r.caseId === t.caseId &&
        r.category === t.category &&
        sameText(r.party, t.party) &&
        pick(r),
    );

  for (const row of rows) {
    const { rowNumber } = row;
    const fail = (message: string, hint: string) =>
      out.errors.push({ rowNumber, message, hint, sheet: 'WORK' });
    const key = Number(row.cells.rowKey);
    const snap = used.has(key) ? undefined : byKey.get(key);
    const touched = (
      [
        'voucherCode',
        'newDate',
        'newAmount',
        'newMethod',
        'statementCode',
        'invoiceCode',
      ] as const
    ).some((k) => text(row, k));
    let target: Target;
    if (snap) {
      used.add(key);
      const locked = LOCKED.find(
        (l) => !sameText(text(row, l.key), snapshotText(snap, l.key)),
      );
      if (locked) {
        fail(
          `Cột "${locked.label}" của hàng có sẵn bị sửa, hàng này không được áp`,
          H.workLocked,
        );
        continue;
      }
      target = {
        ...snap,
        debt: work.debts.find((d) => d.id === snap.debtId) ?? null,
      };
    } else {
      // Hàng thêm mà chưa điền chứng từ nào thì chưa có gì để làm.
      if (!touched) continue;
      const found = resolveTarget(row, work, caseIds);
      if ('message' in found) {
        fail(found.message, found.hint);
        continue;
      }
      target = found;
    }

    const base = {
      groupId: target.caseId,
      caseCode: target.caseCode,
      groupSignature: groupSignature(current, target.caseId),
      rowNumber,
      fields: null,
      current: null,
      conflict: false,
      draft: null,
      managementId: null,
    };
    const view = (
      field: string,
      before: string | number | null | undefined,
      after: string | number,
    ) =>
      out.changes.push({
        ...base,
        id: `work:${rowNumber}:${field}`,
        kind: 'MISMATCH',
        entityId: snap?.voucherId ?? null,
        voucherCode: snap?.voucherCode ?? null,
        field,
        before: String(before ?? ''),
        after: String(after),
        current: String(before ?? ''),
      });

    const amount = row.cells.amount;
    const amountNo =
      amount === undefined ? 0 : (parseImportNumber(amount) ?? 0);
    if (Math.abs(amountNo - (snap?.amount ?? 0)) > TOLERANCE) {
      view('debtAmount', snap?.amount ?? '', amountNo);
    }

    const voucherCode = text(row, 'voucherCode');
    const statementCode = text(row, 'statementCode');
    const invoiceCode = text(row, 'invoiceCode');
    const listed = known(target, (r) => r.voucherCode).find((r) =>
      sameText(r.voucherCode, voucherCode),
    );
    const isNew =
      !voucherCode &&
      (['newDate', 'newAmount', 'newMethod'] as const).some((k) =>
        text(row, k),
      );
    if (snap?.voucherCode && !sameText(snap.voucherCode, voucherCode)) {
      view('voucherCode', snap.voucherCode, voucherCode);
    } else if (voucherCode && !listed) {
      view('voucherCode', '', voucherCode);
    }

    const removedVoucher = !!snap?.voucherCode && !voucherCode;
    if (isNew && !removedVoucher) {
      const draft = readNewVoucher(row, target, snap?.note ?? '');
      if (typeof draft === 'string') fail(draft, H.workNewVoucher);
      else {
        out.changes.push({
          ...base,
          id: `work:${rowNumber}:create`,
          kind: 'CREATE',
          entityId: null,
          voucherCode: null,
          field: null,
          before: null,
          after: null,
          conflict: stale.has(target.caseId),
          draft,
        });
      }
    } else if (!sameText(statementCode, snap?.statementCode)) {
      if (snap?.statementCode && snap.voucherId && canEditLinks) {
        out.changes.push({
          ...base,
          id: `work:${rowNumber}:statement`,
          kind: statementCode ? 'LINK_CHANGE' : 'LINK_REMOVE',
          target: 'MANAGEMENT',
          entityId: reconEntityKey(target.caseId, snap.voucherId),
          voucherId: snap.voucherId,
          voucherCode: snap.voucherCode,
          field: 'managementCode',
          before: snap.statementCode,
          after: statementCode || null,
          current: snap.statementCode,
        });
      } else if (snap?.statementCode) {
        view('managementCode', snap.statementCode, statementCode);
      } else if (listed?.voucherId && !listed.statementCode) {
        out.changes.push({
          ...base,
          id: `work:${rowNumber}:statement`,
          kind: 'LINK_ADD',
          target: 'MANAGEMENT',
          entityId: reconEntityKey(target.caseId, listed.voucherId),
          voucherId: listed.voucherId,
          voucherCode: listed.voucherCode,
          field: 'managementCode',
          before: null,
          after: statementCode,
        });
      } else if (listed?.statementCode) {
        if (!sameText(listed.statementCode, statementCode)) {
          view('managementCode', listed.statementCode, statementCode);
        }
      } else {
        fail(
          'Có Mã sao kê nhưng chưa có Mã thu chi hoặc phiếu mới',
          H.workStatement,
        );
      }
    }

    if (sameText(invoiceCode, snap?.invoiceCode)) continue;
    if (snap?.invoiceCode && snap.invoiceId && canEditLinks) {
      out.invoices.push({
        rowNumber,
        caseId: target.caseId,
        caseCode: target.caseCode,
        category: target.category,
        debt: target.debt,
        code: invoiceCode,
        replaces: { invoiceId: snap.invoiceId, code: snap.invoiceCode },
      });
    } else if (snap?.invoiceCode) {
      view('invoice', snap.invoiceCode, invoiceCode);
    } else if (
      !known(target, (r) => r.invoiceCode).some((r) =>
        sameText(r.invoiceCode, invoiceCode),
      )
    ) {
      out.invoices.push({
        rowNumber,
        caseId: target.caseId,
        caseCode: target.caseCode,
        category: target.category,
        debt: target.debt,
        code: invoiceCode,
      });
    }
  }
  return out;
}
