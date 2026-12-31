import * as ExcelJS from 'exceljs';

import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';
import { RECONCILIATION_GARAGE_SHEET } from './reconciliation-garage-columns';
import { RECONCILIATION_GARAGE_INVOICE_SHEET } from './reconciliation-garage-invoice-sheet.helper';
import { findReconciliationGarageHeader } from './reconciliation-garage-parse.helper';
import type {
  ReconciliationGarageReview,
  ReconciliationGarageReviewRow,
  ReconciliationGarageReviewSheet,
} from './reconciliation-garage-review.types';

import { WORK_SHEETS } from './reconciliation-garage-work-columns';
import { findWorkHeader } from './reconciliation-garage-work-parse.helper';

/** Thay đổi đã lưu trong lô sau khi áp dụng (`applied` = kế toán đã chọn). */
export type ReconciliationGarageResultChange = ReconciliationGarageChange & {
  applied?: boolean;
};

export const RECONCILIATION_GARAGE_RESULT_HEADER = 'Kết quả';

export const RECONCILIATION_GARAGE_RESULT_LABELS = {
  applied: 'Đã áp dụng',
  appliedUnlinked: 'Đã áp dụng, không gắn sao kê',
  skipped: 'Bỏ qua',
  error: 'Lỗi',
  viewOnly: 'Chỉ xem',
  unchanged: 'Không đổi',
} as const;

/** Phiếu mới có Mã dòng tiền nhưng không gắn được (dòng cảnh báo kế toán đã chọn). */
const unlinked = (c: ReconciliationGarageResultChange) =>
  c.kind === 'CREATE' && !!c.draft?.managementCode && !c.managementId;

/** Câu kết quả của một dòng file sau khi áp dụng. */
export function reconciliationGarageResultLabel(
  row: ReconciliationGarageReviewRow,
  changesById: Map<string, ReconciliationGarageResultChange>,
): string {
  const L = RECONCILIATION_GARAGE_RESULT_LABELS;
  if (row.status === 'ERROR') {
    const texts = row.messages
      .filter((m) => m.level === 'ERROR')
      .map((m) => m.text);
    return texts.length ? `${L.error}: ${texts.join('; ')}` : L.error;
  }
  const changes = row.changeIds
    .map((id) => changesById.get(id))
    .filter((c): c is ReconciliationGarageResultChange => !!c);
  const applied = changes.filter((c) => c.applied);
  if (applied.length) {
    return applied.some(unlinked) ? L.appliedUnlinked : L.applied;
  }
  if (['CREATE', 'LINK', 'WARNING'].includes(row.status)) return L.skipped;
  if (row.status === 'MISMATCH') return L.viewOnly;
  return L.unchanged;
}

const SHEETS: Record<ReconciliationGarageReviewSheet, string> = {
  WORK: WORK_SHEETS.work,
  RECON: RECONCILIATION_GARAGE_SHEET,
  INVOICE: RECONCILIATION_GARAGE_INVOICE_SHEET,
};

function writeColumn(
  ws: ExcelJS.Worksheet,
  headerRow: number,
  labels: Map<number, string>,
): void {
  const column = ws.columnCount + 1;
  const header = ws.getRow(headerRow).getCell(column);
  header.value = RECONCILIATION_GARAGE_RESULT_HEADER;
  header.font = { bold: true };
  ws.getColumn(column).width = 40;
  for (const [rowNumber, label] of labels) {
    if (rowNumber > headerRow)
      ws.getRow(rowNumber).getCell(column).value = label;
  }
}

/**
 * File kết quả: bản sao file upload thêm cột "Kết quả" cuối sheet Đối soát (file cũ: sheet Đối chiếu và Hóa đơn),
 * ghi theo số dòng của bản xem trước. Dòng bị xóa khỏi file (không có số dòng) không ghi.
 */
export async function buildReconciliationGarageResultWorkbook(
  buffer: Buffer,
  review: ReconciliationGarageReview,
  changes: ReconciliationGarageResultChange[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const changesById = new Map(changes.map((c) => [c.id, c]));
  const labels: Record<ReconciliationGarageReviewSheet, Map<number, string>> = {
    WORK: new Map(),
    RECON: new Map(),
    INVOICE: new Map(),
  };
  for (const row of review.groups.flatMap((g) => g.rows)) {
    if (row.rowNumber === null) continue;
    labels[row.sheet].set(
      row.rowNumber,
      reconciliationGarageResultLabel(row, changesById),
    );
  }
  const work = wb.getWorksheet(SHEETS.WORK);
  if (work) {
    writeColumn(work, findWorkHeader(work).headerRow, labels.WORK);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const recon = wb.getWorksheet(SHEETS.RECON);
  if (recon) {
    writeColumn(
      recon,
      findReconciliationGarageHeader(recon).headerRow,
      labels.RECON,
    );
  }
  const invoice = wb.getWorksheet(SHEETS.INVOICE);
  if (invoice) writeColumn(invoice, 1, labels.INVOICE);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** `a.xlsx` → `a-ket-qua.xlsx`. */
export const reconciliationGarageResultFileName = (fileName: string | null) =>
  `${(fileName ?? 'doi-soat.xlsx').replace(/\.xlsx$/i, '')}-ket-qua.xlsx`;
