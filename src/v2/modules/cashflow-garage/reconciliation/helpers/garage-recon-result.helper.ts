import * as ExcelJS from 'exceljs';

import type { GarageReconChange } from './garage-recon-changes.helper';
import { GARAGE_RECON_SHEET } from './garage-recon-columns';
import { GARAGE_RECON_INVOICE_SHEET } from './garage-recon-invoice-sheet.helper';
import { findGarageReconHeader } from './garage-recon-parse.helper';
import type {
  GarageReconReview,
  GarageReconReviewRow,
  GarageReconReviewSheet,
} from './garage-recon-review.types';

/** Thay đổi đã lưu trong lô sau khi áp dụng (`applied` = kế toán đã chọn). */
export type GarageReconResultChange = GarageReconChange & {
  applied?: boolean;
};

export const GARAGE_RECON_RESULT_HEADER = 'Kết quả';

export const GARAGE_RECON_RESULT_LABELS = {
  applied: 'Đã áp dụng',
  appliedUnlinked: 'Đã áp dụng, không gắn sao kê',
  skipped: 'Bỏ qua',
  error: 'Lỗi',
  viewOnly: 'Chỉ xem',
  unchanged: 'Không đổi',
} as const;

/** Phiếu mới có Mã dòng tiền nhưng không gắn được (dòng cảnh báo kế toán đã chọn). */
const unlinked = (c: GarageReconResultChange) =>
  c.kind === 'CREATE' && !!c.draft?.managementCode && !c.managementId;

/** Câu kết quả của một dòng file sau khi áp dụng. */
export function garageReconResultLabel(
  row: GarageReconReviewRow,
  changesById: Map<string, GarageReconResultChange>,
): string {
  const L = GARAGE_RECON_RESULT_LABELS;
  if (row.status === 'ERROR') {
    const texts = row.messages
      .filter((m) => m.level === 'ERROR')
      .map((m) => m.text);
    return texts.length ? `${L.error}: ${texts.join('; ')}` : L.error;
  }
  const changes = row.changeIds
    .map((id) => changesById.get(id))
    .filter((c): c is GarageReconResultChange => !!c);
  const applied = changes.filter((c) => c.applied);
  if (applied.length) {
    return applied.some(unlinked) ? L.appliedUnlinked : L.applied;
  }
  if (['CREATE', 'LINK', 'WARNING'].includes(row.status)) return L.skipped;
  if (row.status === 'MISMATCH') return L.viewOnly;
  return L.unchanged;
}

const SHEETS: Record<GarageReconReviewSheet, string> = {
  RECON: GARAGE_RECON_SHEET,
  INVOICE: GARAGE_RECON_INVOICE_SHEET,
};

function writeColumn(
  ws: ExcelJS.Worksheet,
  headerRow: number,
  labels: Map<number, string>,
): void {
  const column = ws.columnCount + 1;
  const header = ws.getRow(headerRow).getCell(column);
  header.value = GARAGE_RECON_RESULT_HEADER;
  header.font = { bold: true };
  ws.getColumn(column).width = 40;
  for (const [rowNumber, label] of labels) {
    if (rowNumber > headerRow)
      ws.getRow(rowNumber).getCell(column).value = label;
  }
}

/**
 * File kết quả: bản sao file upload thêm cột "Kết quả" cuối sheet Đối chiếu và sheet Hóa đơn,
 * ghi theo số dòng của bản xem trước. Dòng bị xóa khỏi file (không có số dòng) không ghi.
 */
export async function buildGarageReconResultWorkbook(
  buffer: Buffer,
  review: GarageReconReview,
  changes: GarageReconResultChange[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const changesById = new Map(changes.map((c) => [c.id, c]));
  const labels: Record<GarageReconReviewSheet, Map<number, string>> = {
    RECON: new Map(),
    INVOICE: new Map(),
  };
  for (const row of review.groups.flatMap((g) => g.rows)) {
    if (row.rowNumber === null) continue;
    labels[row.sheet].set(
      row.rowNumber,
      garageReconResultLabel(row, changesById),
    );
  }
  const recon = wb.getWorksheet(SHEETS.RECON);
  if (recon) {
    writeColumn(recon, findGarageReconHeader(recon).headerRow, labels.RECON);
  }
  const invoice = wb.getWorksheet(SHEETS.INVOICE);
  if (invoice) writeColumn(invoice, 1, labels.INVOICE);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** `a.xlsx` → `a-ket-qua.xlsx`. */
export const garageReconResultFileName = (fileName: string | null) =>
  `${(fileName ?? 'doi-chieu.xlsx').replace(/\.xlsx$/i, '')}-ket-qua.xlsx`;
