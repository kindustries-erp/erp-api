import * as ExcelJS from 'exceljs';

import {
  appendResultColumn,
  type ReconRowError,
} from '@/v2/core/engines/reconciliation';

import type { ReconStoredChange } from './reconciliation-finance.types';

/** Sheet điền trong file của các lô cũ. */
export const RECON_SHEET = 'Đối chiếu';

/** Thay đổi đã lưu trong lô sau khi áp (`applied` = kế toán đã chọn). */
export type ReconResultChange = Pick<ReconStoredChange, 'rowNumber'> & {
  applied?: boolean;
};

export const RECON_RESULT_LABELS = {
  applied: 'Đã áp dụng',
  skipped: 'Bỏ qua',
  error: 'Lỗi',
  unchanged: 'Không đổi',
} as const;

/**
 * Câu kết quả theo số dòng file: dòng lỗi ghi lý do; dòng có thay đổi đã chọn là "Đã áp dụng",
 * có thay đổi mà không chọn là "Bỏ qua"; còn lại "Không đổi".
 */
export function reconResultLabels(
  rows: { rowNumber: number }[],
  changes: ReconResultChange[],
  errors: ReconRowError[],
): Map<number, string> {
  const L = RECON_RESULT_LABELS;
  const labels = new Map<number, string>();
  for (const row of rows) labels.set(row.rowNumber, L.unchanged);
  for (const change of changes) {
    if (change.rowNumber === null) continue;
    if (change.applied) labels.set(change.rowNumber, L.applied);
    else if (labels.get(change.rowNumber) !== L.applied) {
      labels.set(change.rowNumber, L.skipped);
    }
  }
  const messages = new Map<number, string[]>();
  for (const e of errors) {
    if (e.rowNumber > 0) {
      messages.set(e.rowNumber, [
        ...(messages.get(e.rowNumber) ?? []),
        e.message,
      ]);
    }
  }
  for (const [rowNumber, texts] of messages) {
    if (labels.get(rowNumber) === L.applied) continue;
    labels.set(rowNumber, `${L.error}: ${texts.join('; ')}`);
  }
  return labels;
}

/** Bản sao file upload thêm cột "Kết quả" cuối sheet Đối chiếu. */
export async function buildReconResultWorkbook(
  original: Buffer,
  labels: Map<number, string>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(original as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(RECON_SHEET);
  if (ws) appendResultColumn(ws, 1, labels);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
