import { GARAGE_PAYMENT_METHODS } from '../../rules/cashflow-catalog';
import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import {
  webRowIds,
  type WebDraftRow,
} from './reconciliation-garage-web-draft.rules';
import {
  WORK_COLUMNS,
  WORK_SHEETS,
  type WorkColumn,
  type WorkSheetKey,
} from './reconciliation-garage-work-columns';
import type { WorkLine } from './reconciliation-garage-work-lines.helper';
import {
  WORK_CATEGORY_LABELS,
  WORK_STOCK_LABELS,
  type WorkAccess,
  type WorkSnapshot,
} from './reconciliation-garage-work.types';
import type { ReconciliationGarageExportSnapshot } from './reconciliation-garage.types';

/** Ngày đã thành `YYYY-MM-DD` để lưu jsonb và trả về web. */
export type WebLine = Record<string, string | number | null>;

/** Ảnh số liệu của phiên web: phần dùng để kiểm, cộng sáu sheet đang hiện. */
export type WebSessionSnapshot = ReconciliationGarageExportSnapshot & {
  work: WorkSnapshot;
  web: {
    at: string;
    /** Khoảng ngày của hóa đơn, sao kê; không có ở phiên mở trước khi lấy cả năm. */
    documents?: { from: string; to: string };
    sheets: Record<WorkSheetKey, WebLine[]>;
  };
};

export interface WebSessionView {
  id: string;
  version: number;
  dateFrom: string | null;
  dateTo: string | null;
  /** Lúc lấy số liệu. */
  snapshotAt: string;
  access: WorkAccess;
  /** Khoảng ngày của hóa đơn, sao kê. */
  documents: { from: string; to: string } | null;
  sheets: {
    key: WorkSheetKey;
    label: string;
    columns: WorkColumn[];
    rows: WebLine[];
  }[];
  /** Khóa nháp của từng hàng sheet Đối soát, cùng thứ tự. */
  rowIds: string[];
  draft: WebDraftRow[];
  /** Hàng nháp không còn chỗ cũ sau khi lấy số liệu mới. */
  moved: string[];
  options: { categories: string[]; methods: string[]; stockParties: string[] };
}

const plainLine = (line: WorkLine): WebLine =>
  Object.fromEntries(
    Object.entries(line).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString().slice(0, 10) : value,
    ]),
  );

export function toWebSheets(
  lines: Record<WorkSheetKey, WorkLine[]>,
): Record<WorkSheetKey, WebLine[]> {
  return {
    work: lines.work.map(plainLine),
    info: lines.info.map(plainLine),
    cash: lines.cash.map(plainLine),
    out: lines.out.map(plainLine),
    in: lines.in.map(plainLine),
    bank: lines.bank.map(plainLine),
  };
}

/** Ghi chú riêng chỉ có trên web, không có trong file của script đối soát tháng. */
const webColumns = (key: WorkSheetKey): WorkColumn[] =>
  key !== 'work'
    ? WORK_COLUMNS[key]
    : WORK_COLUMNS.work.flatMap((c): WorkColumn[] => {
        if (c.key === 'note') return [{ ...c, header: 'Ghi chú (phiếu mới)' }];
        if (c.key !== 'verdict') return [c];
        return [
          c,
          { key: 'memo', header: 'Ghi chú riêng', width: 28, format: 'text' },
        ];
      });

export function toWebSessionView(
  session: ReconciliationBatchGarage,
  moved: string[] = [],
): WebSessionView {
  const { work, web } = session.snapshot as unknown as WebSessionSnapshot;
  return {
    id: session.id,
    version: session.draftVersion,
    dateFrom: session.dateFrom,
    dateTo: session.dateTo,
    snapshotAt: web.at,
    access: work.access,
    documents: web.documents ?? null,
    sheets: (Object.keys(WORK_SHEETS) as WorkSheetKey[]).map((key) => ({
      key,
      label: WORK_SHEETS[key],
      columns: webColumns(key),
      rows: web.sheets[key],
    })),
    rowIds: webRowIds(work.rows),
    draft: session.draft ?? [],
    moved,
    options: {
      categories: Object.values(WORK_CATEGORY_LABELS),
      methods: [...GARAGE_PAYMENT_METHODS],
      stockParties: [...WORK_STOCK_LABELS],
    },
  };
}
