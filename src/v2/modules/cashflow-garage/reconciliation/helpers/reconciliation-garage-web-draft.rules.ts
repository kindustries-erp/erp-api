import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';
import { codeOfLabel } from './reconciliation-garage-labels';
import type { WorkParsedRow } from './reconciliation-garage-work-parse.helper';
import {
  WORK_CATEGORY_LABELS,
  type WorkSnapshot,
  type WorkSnapshotRow,
} from './reconciliation-garage-work.types';

/** Các ô điền được trên trang đối soát web. Mã thu chi có sẵn chỉ xem, như file Excel: hệ thống không nhận gắn tay. */
export const WEB_DRAFT_KEYS = [
  'newDate',
  'newAmount',
  'newMethod',
  'statementCode',
  'invoiceCode',
  'note',
  'memo',
  // Mã đang gắn ở ô lúc người dùng chọn đổi hoặc gỡ: ô khác mã này thì nháp không còn áp được vào hàng
  'statementFrom',
  'invoiceFrom',
] as const;
/** Giá trị ô khi người dùng gỡ chứng từ đã gắn (ô trống là chưa điền gì). */
export const WEB_CLEAR = '__CLEAR__';
const LINKS = [
  { key: 'statementCode', from: 'statementFrom' },
  { key: 'invoiceCode', from: 'invoiceFrom' },
] as const;
/** Ghi chú riêng của người đối soát: chỉ nằm trong nháp, không đi vào phiếu thu chi. */
const MEMO = 'memo';
/** Khớp giới hạn của `WebDraftCellsDto.memo`. */
export const WEB_MEMO_MAX = 1000;
export type WebDraftKey = (typeof WEB_DRAFT_KEYS)[number];
export type WebDraftCells = Partial<Record<WebDraftKey, string | number>>;

/** Một hàng có ô đang điền. Ba cột định danh luôn lưu kèm để hàng còn đọc được khi khoản nợ cũ không còn. */
export interface WebDraftRow {
  /** Khóa của hàng có sẵn (`webRowIds`), hoặc `new:<uuid>` của hàng thêm. */
  id: string;
  caseCode: string;
  /** Nhãn hạng mục như trên sheet. */
  category: string;
  party: string;
  cells: WebDraftCells;
}

export const NEW_ROW_PREFIX = 'new:';
export const isAddedRow = (row: Pick<WebDraftRow, 'id'>) =>
  row.id.startsWith(NEW_ROW_PREFIX);

const VOUCHER_KEYS = ['newDate', 'newAmount', 'newMethod'] as const;
const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();
const filled = (cells: WebDraftCells, key: WebDraftKey) =>
  String(cells[key] ?? '').trim() !== '';
/** Có ô sẽ gửi đi kiểm tra và ghi, không tính ghi chú riêng. */
export const hasFills = (row: Pick<WebDraftRow, 'cells'>) =>
  WEB_DRAFT_KEYS.some(
    (k) =>
      k !== MEMO &&
      k !== 'statementFrom' &&
      k !== 'invoiceFrom' &&
      filled(row.cells, k),
  );
const hasNewVoucher = (cells: WebDraftCells) =>
  VOUCHER_KEYS.some((k) => filled(cells, k));

/**
 * Khóa từng hàng theo phiếu, khoản nợ và chứng từ. Số thứ tự hàng đổi khi có chứng từ mới nên không dùng làm khóa:
 * ô đã điền có thể rơi sang hàng khác.
 */
export function webRowIds(rows: WorkSnapshotRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = [
      r.caseId,
      r.debtId ?? `${r.category}/${r.party}`,
      r.voucherId ?? '-',
      r.invoiceId ?? '-',
    ].join(':');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base}:${n}` : base;
  });
}

/** Bỏ ô trống và hàng không còn ô nào. */
export function compactDraft(rows: WebDraftRow[]): WebDraftRow[] {
  return rows.flatMap((r) => {
    const cells: WebDraftCells = {};
    for (const key of WEB_DRAFT_KEYS) {
      if (filled(r.cells, key)) cells[key] = r.cells[key];
    }
    for (const { key, from } of LINKS)
      if (!filled(cells, key)) delete cells[from];
    // Hàng vừa thêm chưa điền chứng từ vẫn giữ để người dùng làm tiếp.
    return Object.keys(cells).length || isAddedRow(r) ? [{ ...r, cells }] : [];
  });
}

/** Phiếu mới không đè lên phiếu hàng đã có. Sao kê, hóa đơn chỉ thay đúng mã người dùng đã thấy lúc đổi. */
const fits = (cells: WebDraftCells, row: WorkSnapshotRow) =>
  !(hasNewVoucher(cells) && row.voucherCode) &&
  LINKS.every(
    ({ key, from }) =>
      !filled(cells, key) || same(String(cells[from] ?? ''), row[key] ?? ''),
  );

/** Hàng `id` cùng khoản, cùng phiếu thu chi với hàng nháp: chỉ khác hóa đơn. */
const sameVoucher = (row: WorkSnapshotRow, id: string, draftId: string) =>
  !!row.voucherId &&
  id.split(row.voucherId)[0] === draftId.split(row.voucherId)[0] &&
  draftId.includes(row.voucherId);

/** Nháp thành hàng như đọc từ sheet Đối soát. Số hàng là STT trên trang; hàng thêm đánh tiếp sau hàng cuối. */
export function draftToWorkRows(
  work: WorkSnapshot,
  draft: WebDraftRow[],
): { rows: WorkParsedRow[]; draftKeys: Record<string, string> } {
  const byId = new Map(webRowIds(work.rows).map((id, i) => [id, work.rows[i]]));
  const rows: WorkParsedRow[] = [];
  const draftKeys: Record<string, string> = {};
  let next = work.rows.length;
  for (const d of draft) {
    if (!hasFills(d)) continue;
    const snap = byId.get(d.id);
    const {
      memo: _memo,
      statementFrom: _statement,
      invoiceFrom: _invoice,
      ...cells
    } = d.cells;
    for (const { key } of LINKS) if (cells[key] === WEB_CLEAR) cells[key] = '';
    const rowNumber = snap ? snap.key : ++next;
    draftKeys[rowNumber] = d.id;
    const own: WorkParsedRow['cells'] = snap
      ? {
          caseCode: snap.caseCode,
          category: WORK_CATEGORY_LABELS[snap.category],
          party: snap.party,
          rowKey: snap.key,
          ...(snap.amount === null ? {} : { amount: snap.amount }),
          ...(snap.voucherCode ? { voucherCode: snap.voucherCode } : {}),
          ...(snap.statementCode ? { statementCode: snap.statementCode } : {}),
          ...(snap.invoiceCode ? { invoiceCode: snap.invoiceCode } : {}),
          ...(snap.note ? { note: snap.note } : {}),
        }
      : { caseCode: d.caseCode, category: d.category, party: d.party };
    rows.push({ rowNumber, cells: { ...own, ...cells } });
  }
  rows.sort((a, b) => a.rowNumber - b.rowNumber);
  return { rows, draftKeys };
}

/**
 * Đặt nháp vào số liệu mới. Hàng cũ còn chỗ thì giữ nguyên; hết chỗ thì sang hàng trống cùng khoản, không có thì
 * thành hàng thêm và báo lại (`moved`) để người dùng tự quyết. Không bỏ ô nào, trừ chứng từ hệ thống đã ghi đúng như
 * nháp.
 */
export function rebaseDraft(
  work: WorkSnapshot,
  draft: WebDraftRow[],
  newId: () => string,
): { draft: WebDraftRow[]; moved: string[] } {
  const ids = webRowIds(work.rows);
  const byId = new Map(ids.map((id, i) => [id, work.rows[i]]));
  const taken = new Set(draft.map((d) => d.id));
  const moved: string[] = [];
  /** Ghi chú riêng của khoản không còn hàng trống: nối vào hàng đang có nháp của khoản đó. */
  const memos: { memo: string; into: Set<string>; row: WebDraftRow }[] = [];
  const out = draft.flatMap((d): WebDraftRow[] => {
    if (isAddedRow(d)) return [d];
    const category = codeOfLabel(WORK_CATEGORY_LABELS, d.category);
    const item = work.rows.flatMap((r, i) =>
      same(r.caseCode, d.caseCode) &&
      r.category === category &&
      same(r.party, d.party)
        ? [{ row: r, id: ids[i] }]
        : [],
    );
    const cells = { ...d.cells };
    for (const { key, from } of LINKS) {
      const value = String(cells[key] ?? '');
      const old = String(cells[from] ?? '');
      const has = (code: string) =>
        item.some(
          ({ row, id }) =>
            same(row[key] ?? '', code) &&
            (key === 'invoiceCode' || !old || sameVoucher(row, id, d.id)),
        );
      const done =
        value === WEB_CLEAR ? !has(old) : has(value) && !(old && has(old));
      if (value && done) {
        delete cells[key];
        delete cells[from];
      }
    }
    const now = { ...d, cells };
    const own = byId.get(d.id);
    if (own && fits(cells, own)) return [now];
    // Sao kê của một phiếu có sẵn không được tự chuyển sang phiếu khác.
    const movable = hasNewVoucher(cells) || !filled(cells, 'statementCode');
    const free = movable
      ? item.find(({ row, id }) => !taken.has(id) && fits(cells, row))
      : item.find(
          ({ row, id }) =>
            !taken.has(id) && sameVoucher(row, id, d.id) && fits(cells, row),
        );
    if (free) {
      taken.add(free.id);
      return [{ ...now, id: free.id }];
    }
    if (!Object.keys(cells).length) return [];
    if (item.length && !hasFills(now)) {
      memos.push({
        memo: String(cells.memo),
        into: new Set(item.map(({ id }) => id)),
        row: now,
      });
      return [];
    }
    const id = `${NEW_ROW_PREFIX}${newId()}`;
    // Chứng từ muốn thay đã bị người khác đổi: giữ mã mới để người dùng tự đặt lại, bỏ lệnh gỡ
    for (const { key, from } of LINKS) {
      delete cells[from];
      if (cells[key] === WEB_CLEAR) delete cells[key];
    }
    if (!Object.keys(cells).length) return [];
    moved.push(id);
    return [{ ...now, id }];
  });
  for (const { memo, into, row } of memos) {
    const host = out.find((d) => into.has(d.id));
    const text = [host?.cells.memo, memo].filter(Boolean).join('\n');
    if (host && text.length <= WEB_MEMO_MAX) {
      host.cells = { ...host.cells, memo: text };
    } else {
      const id = `${NEW_ROW_PREFIX}${newId()}`;
      moved.push(id);
      out.push({ ...row, id });
    }
  }
  return { draft: compactDraft(out), moved };
}

/**
 * Bỏ khỏi nháp các ô vừa ghi vào hệ thống; ô lỗi hoặc không chọn vẫn còn, ghi chú riêng luôn còn. Hàng thêm chỉ còn
 * ghi chú riêng thì đổi khóa `done:` để lần lấy số liệu kế tiếp đặt ghi chú vào hàng thật của khoản.
 */
export function removeApplied(
  draft: WebDraftRow[],
  applied: ReconciliationGarageChange[],
  draftKeys: Record<string, string>,
): WebDraftRow[] {
  const done = new Map<string, Set<WebDraftKey>>();
  for (const change of applied) {
    const id = draftKeys[String(change.rowNumber)];
    if (!id) continue;
    const keys = done.get(id) ?? new Set<WebDraftKey>();
    if (change.kind === 'CREATE') {
      for (const k of [...VOUCHER_KEYS, 'statementCode', 'note'] as const) {
        keys.add(k);
      }
    } else {
      const link = LINKS[change.target === 'INVOICE' ? 1 : 0];
      keys.add(link.key).add(link.from);
    }
    done.set(id, keys);
  }
  return draft.flatMap((row) => {
    const keys = done.get(row.id);
    if (!keys) return [row];
    const cells = { ...row.cells };
    keys.forEach((k) => delete cells[k]);
    const left = Object.keys(cells).some((k) => k !== 'note' && k !== MEMO);
    if (left) return [{ ...row, cells }];
    if (!filled(cells, MEMO)) return [];
    const id = isAddedRow(row)
      ? row.id.replace(NEW_ROW_PREFIX, 'done:')
      : row.id;
    return [{ ...row, id, cells: { memo: cells.memo } }];
  });
}
