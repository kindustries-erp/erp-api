import {
  isLinkChange,
  reconEntityKey,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
} from './reconciliation-garage-changes.helper';
import { RECONCILIATION_GARAGE_COLUMNS } from './reconciliation-garage-columns';
import {
  RECONCILIATION_GARAGE_CONFLICT_WARNING,
  RECONCILIATION_GARAGE_HINTS,
} from './reconciliation-garage-hints';
import type { ReconciliationGarageInvoiceParsedRow } from './reconciliation-garage-invoice-sheet.helper';
import type { ReconciliationGarageParsedRow } from './reconciliation-garage-parse.helper';
import type {
  ReconciliationGarageRowError,
  ReconciliationGarageUploadedRow,
} from './reconciliation-garage-rows.helper';
import type {
  ReconciliationGarageReview,
  ReconciliationGarageReviewCells,
  ReconciliationGarageReviewCounts,
  ReconciliationGarageReviewGroup,
  ReconciliationGarageReviewMessage,
  ReconciliationGarageReviewRow,
  ReconciliationGarageReviewSheet,
  ReconciliationGarageReviewStatus,
} from './reconciliation-garage-review.types';
import { WORK_COLUMNS } from './reconciliation-garage-work-columns';
import type {
  WorkParsedRow,
  WorkReadKey,
} from './reconciliation-garage-work-parse.helper';
import type { ReconciliationGarageExportSnapshot } from './reconciliation-garage.types';

export interface ReconciliationGarageReviewInput {
  snapshot: ReconciliationGarageExportSnapshot;
  parsedRows: ReconciliationGarageParsedRow[];
  invoiceRows: ReconciliationGarageInvoiceParsedRow[] | null;
  /** Dòng sheet Đối soát; có thì hai danh sách trên rỗng. */
  workRows: WorkParsedRow[] | null;
  uploaded: ReconciliationGarageUploadedRow[];
  current: ReconciliationGarageCurrent;
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
}

const MISSING_TEXT =
  'Dòng bị xóa khỏi file; áp dụng không xóa gì trên hệ thống';

const sheetOfChange = (
  c: ReconciliationGarageChange,
): ReconciliationGarageReviewSheet => {
  if (c.id.startsWith('work:')) return 'WORK';
  return c.target === 'INVOICE' ? 'INVOICE' : 'RECON';
};
const rowId = (sheet: ReconciliationGarageReviewSheet, rowNumber: number) =>
  `${sheet}:${rowNumber}`;
const WORK_FIELD_HEADERS: Record<string, string> = {
  debtAmount: headerOfWork('amount'),
  voucherCode: headerOfWork('voucherCode'),
  managementCode: headerOfWork('statementCode'),
  invoice: headerOfWork('invoiceCode'),
};
function headerOfWork(key: string): string {
  return WORK_COLUMNS.work.find((c) => c.key === key)?.header ?? key;
}
const headerOf = (c: ReconciliationGarageChange) => {
  const field = c.field ?? '';
  if (sheetOfChange(c) === 'WORK') return WORK_FIELD_HEADERS[field] ?? field;
  return legacyHeaderOf(field);
};
const legacyHeaderOf = (field: string) =>
  RECONCILIATION_GARAGE_COLUMNS.find((c) => c.key === field)?.header ?? field;

function toCells(
  cells: Record<string, unknown>,
): ReconciliationGarageReviewCells {
  const out: ReconciliationGarageReviewCells = {};
  for (const [k, v] of Object.entries(cells)) {
    if (v === undefined) continue;
    out[k] =
      typeof v === 'number' || typeof v === 'string' ? v : JSON.stringify(v);
  }
  return out;
}

/** Ô sheet Đối soát theo tên cột chung của bản xem trước. */
const WORK_CELLS: Record<string, WorkReadKey> = {
  caseCode: 'caseCode',
  category: 'category',
  partner: 'party',
  debtAmount: 'amount',
  voucherCode: 'voucherCode',
  date: 'newDate',
  amount: 'newAmount',
  method: 'newMethod',
  managementCode: 'statementCode',
  invoiceNo: 'invoiceCode',
  note: 'note',
};
const workCells = (row: WorkParsedRow): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(WORK_CELLS).map(([key, from]) => [key, row.cells[from]]),
  );

function changeMessages(
  c: ReconciliationGarageChange,
): ReconciliationGarageReviewMessage[] {
  if (c.warning) {
    return [
      { level: 'WARNING', text: c.warning.message, hint: c.warning.hint },
    ];
  }
  if (c.kind === 'CREATE') {
    return c.conflict
      ? [
          {
            level: 'WARNING',
            text: RECONCILIATION_GARAGE_CONFLICT_WARNING,
            hint: RECONCILIATION_GARAGE_HINTS.conflict,
          },
        ]
      : [];
  }
  if (c.kind === 'LINK_ADD') {
    const what = c.target === 'INVOICE' ? 'hóa đơn' : 'sao kê';
    const part = c.invoiceAmount
      ? `, cấn ${c.invoiceAmount.toLocaleString('vi-VN')} vào hạng mục`
      : '';
    return [
      {
        level: 'INFO',
        text: `Gắn ${what} ${c.after ?? ''}${part}`,
        hint: null,
      },
    ];
  }
  if (c.kind === 'LINK_CHANGE' || c.kind === 'LINK_REMOVE') {
    const what = c.target === 'INVOICE' ? 'hóa đơn' : 'sao kê';
    const part = c.invoiceAmount
      ? `, cấn ${c.invoiceAmount.toLocaleString('vi-VN')} vào hạng mục`
      : '';
    return [
      {
        level: 'INFO',
        text:
          c.kind === 'LINK_CHANGE'
            ? `Đổi ${what} ${c.before ?? ''} sang ${c.after ?? ''}${part}`
            : `Gỡ ${what} ${c.before ?? ''}`,
        hint: null,
      },
    ];
  }
  if (c.kind === 'MISMATCH') {
    const now = c.conflict ? `; hệ thống đang là "${c.current ?? ''}"` : '';
    return [
      {
        level: 'INFO',
        text: `${headerOf(c)}: "${c.before ?? ''}" → "${c.after ?? ''}"${now}`,
        hint: RECONCILIATION_GARAGE_HINTS.mismatch,
      },
    ];
  }
  return [{ level: 'INFO', text: MISSING_TEXT, hint: null }];
}

function statusOf(
  messages: ReconciliationGarageReviewMessage[],
  changes: ReconciliationGarageChange[],
): ReconciliationGarageReviewStatus {
  if (messages.some((m) => m.level === 'ERROR')) return 'ERROR';
  if (messages.some((m) => m.level === 'WARNING')) return 'WARNING';
  const kinds = new Set(changes.map((c) => c.kind));
  const hasLink = changes.some(isLinkChange);
  if (kinds.has('CREATE')) return 'CREATE';
  if (hasLink) return 'LINK';
  if (kinds.has('MISMATCH')) return 'MISMATCH';
  if (kinds.has('MISSING')) return 'MISSING';
  return 'UNCHANGED';
}

function buildRow(input: {
  sheet: ReconciliationGarageReviewSheet;
  rowNumber: number | null;
  id?: string;
  cells: ReconciliationGarageReviewCells;
  current: ReconciliationGarageReviewCells | null;
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
}): ReconciliationGarageReviewRow {
  const messages: ReconciliationGarageReviewMessage[] = [
    ...input.errors.map((e) => ({
      level: 'ERROR' as const,
      text: e.message,
      hint: e.hint ?? null,
    })),
    ...input.changes.flatMap(changeMessages),
  ];
  return {
    id: input.id ?? rowId(input.sheet, input.rowNumber ?? 0),
    sheet: input.sheet,
    rowNumber: input.rowNumber,
    status: statusOf(messages, input.changes),
    changeIds: input.changes.map((c) => c.id),
    cells: input.cells,
    current: input.current,
    messages,
  };
}

function bucket<T>(items: T[], key: (t: T) => string | null) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === null) continue;
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/**
 * Dựng dữ liệu cho drawer xem trước: mọi dòng của hai sheet (và dòng bị xóa khỏi file), nhóm theo PDV,
 * mỗi dòng có trạng thái, thay đổi sinh ra, ô file, ô hệ thống và thông báo kèm gợi ý.
 */
export function buildReconciliationGarageReview(
  input: ReconciliationGarageReviewInput,
): ReconciliationGarageReview {
  const { snapshot, current } = input;
  const changesAt = bucket(input.changes, (c) =>
    c.rowNumber === null ? null : rowId(sheetOfChange(c), c.rowNumber),
  );
  const errorsAt = bucket(input.errors, (e) =>
    rowId(e.sheet ?? 'RECON', e.rowNumber),
  );
  const uploadedAt = new Map(input.uploaded.map((r) => [r.rowNumber, r]));
  const caseByCode = new Map(
    Object.values(snapshot.cases).map((c) => [c.code.toUpperCase(), c.id]),
  );
  const snapRow = new Map(snapshot.rows.map((r) => [String(r.key), r]));
  const snapInvoice = new Map(
    (snapshot.invoices ?? []).map((r) => [String(r.key), r]),
  );
  const byCode = (code: string | number | undefined) =>
    caseByCode.get(`${code ?? ''}`.trim().toUpperCase()) ?? null;
  const placed: {
    caseId: string | null;
    row: ReconciliationGarageReviewRow;
  }[] = [];
  const used = new Set<string>();
  const place = (
    sheet: ReconciliationGarageReviewSheet,
    rowNumber: number,
    cells: Record<string, unknown>,
    caseOf: () => string | null,
    currentCells: ReconciliationGarageReviewCells | null,
  ) => {
    const id = rowId(sheet, rowNumber);
    used.add(id);
    const changes = changesAt.get(id) ?? [];
    placed.push({
      caseId: changes[0]?.groupId ?? caseOf(),
      row: buildRow({
        sheet,
        rowNumber,
        cells: toCells(cells),
        current: currentCells,
        changes,
        errors: errorsAt.get(id) ?? [],
      }),
    });
  };
  for (const p of input.parsedRows) {
    const up = uploadedAt.get(p.rowNumber);
    const live = up?.voucherId
      ? current.vouchers.get(reconEntityKey(up.caseId, up.voucherId))
      : undefined;
    place(
      'RECON',
      p.rowNumber,
      p.cells,
      () =>
        up?.caseId ??
        snapRow.get(String(p.cells.rowKey))?.caseId ??
        byCode(p.cells.caseCode),
      live ? toCells(live) : null,
    );
  }
  for (const p of input.invoiceRows ?? []) {
    place(
      'INVOICE',
      p.rowNumber,
      p.cells,
      () =>
        snapInvoice.get(String(p.cells.rowKey))?.caseId ??
        byCode(p.cells.caseCode),
      null,
    );
  }
  const workCaseIds = new Map(
    Object.entries(snapshot.work?.caseCodes ?? {}).map(([code, id]) => [
      code.toUpperCase(),
      id,
    ]),
  );
  for (const p of input.workRows ?? []) {
    // Hàng trống cuối sheet chỉ có công thức, không đưa vào bản xem trước.
    if (!p.cells.caseCode && !errorsAt.has(rowId('WORK', p.rowNumber))) {
      continue;
    }
    place(
      'WORK',
      p.rowNumber,
      workCells(p),
      () => workCaseIds.get(`${p.cells.caseCode ?? ''}`.toUpperCase()) ?? null,
      null,
    );
  }
  for (const c of input.changes.filter((x) => x.rowNumber === null)) {
    placed.push({ caseId: c.groupId, row: missingRow(c, snapshot) });
  }
  for (const [id, errors] of errorsAt) {
    if (used.has(id)) continue;
    const e = errors[0];
    placed.push({
      caseId: null,
      row: buildRow({
        sheet: e.sheet ?? 'RECON',
        rowNumber: e.rowNumber,
        cells: {},
        current: null,
        changes: [],
        errors,
      }),
    });
  }
  return toReview(placed, snapshot);
}

function missingRow(
  c: ReconciliationGarageChange,
  snapshot: ReconciliationGarageExportSnapshot,
): ReconciliationGarageReviewRow {
  const caseCode = snapshot.cases[c.groupId]?.code ?? '';
  let cells: ReconciliationGarageReviewCells = { caseCode };
  if (c.target === 'INVOICE') {
    const snap = snapshot.invoices?.find(
      (s) => s.caseId === c.groupId && s.invoiceId === c.entityId,
    );
    if (snap) cells = { caseCode, ...toCells({ ...snap.texts }) };
  } else {
    const snap = snapshot.rows.find(
      (r) =>
        r.voucherId && reconEntityKey(r.caseId, r.voucherId) === c.entityId,
    );
    if (snap?.texts) {
      cells = {
        caseCode,
        voucherCode: snap.voucherCode,
        ...toCells({ ...snap.texts }),
      };
    }
  }
  return buildRow({
    sheet: sheetOfChange(c),
    rowNumber: null,
    id: `missing:${c.id}`,
    cells,
    current: null,
    changes: [c],
    errors: [],
  });
}

const sortRows = (
  a: ReconciliationGarageReviewRow,
  b: ReconciliationGarageReviewRow,
) =>
  (a.sheet === b.sheet ? 0 : a.sheet === 'RECON' ? -1 : 1) ||
  (a.rowNumber ?? Number.MAX_SAFE_INTEGER) -
    (b.rowNumber ?? Number.MAX_SAFE_INTEGER);

function toReview(
  placed: { caseId: string | null; row: ReconciliationGarageReviewRow }[],
  snapshot: ReconciliationGarageExportSnapshot,
): ReconciliationGarageReview {
  const counts: ReconciliationGarageReviewCounts = {
    cases: 0,
    rows: placed.length,
    error: 0,
    warning: 0,
    create: 0,
    link: 0,
    mismatch: 0,
    missing: 0,
    unchanged: 0,
  };
  const groups = new Map<string, ReconciliationGarageReviewGroup>();
  for (const { caseId, row } of placed) {
    counts[row.status.toLowerCase() as Lowercase<typeof row.status>] += 1;
    const info = caseId ? snapshot.cases[caseId] : undefined;
    const key = info ? info.id : '';
    let group = groups.get(key);
    if (!group) {
      group = {
        caseId: info?.id ?? null,
        caseCode: info?.code ?? '',
        plate: info?.plate ?? '',
        customer: info?.customer ?? '',
        outstanding: info?.outstanding ?? null,
        counts: { error: 0, warning: 0, change: 0 },
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row);
    if (row.status === 'ERROR') group.counts.error += 1;
    else if (row.status === 'WARNING') group.counts.warning += 1;
    else if (row.status !== 'UNCHANGED') group.counts.change += 1;
  }
  const list = [...groups.values()];
  for (const g of list) g.rows.sort(sortRows);
  // Theo thứ tự PDV trong file đã tải; nhóm chưa xác định PDV xếp cuối.
  const order = Object.keys(snapshot.cases);
  const rank = (g: ReconciliationGarageReviewGroup) =>
    g.caseId === null ? Number.MAX_SAFE_INTEGER : order.indexOf(g.caseId);
  list.sort((a, b) => rank(a) - rank(b));
  counts.cases = list.filter((g) => g.caseId !== null).length;
  return { groups: list, counts };
}
