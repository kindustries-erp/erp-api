/**
 * Vòng đời lô đối chiếu bằng file, dùng chung cho mọi module:
 * EXPORT (tải file) → UPLOAD/PREVIEWED (đã đọc, chưa ghi) → APPLIED → REVERTED;
 * lô UPLOAD chưa áp có thể thành DISCARDED (bỏ tay, hoặc khi lô khác cùng file xuất được upload/áp).
 * Lô REVERT là bản ghi của một lần hoàn tác, luôn ở trạng thái APPLIED.
 */
export type ReconciliationBatchKind = 'EXPORT' | 'UPLOAD' | 'REVERT';

export type ReconciliationBatchStatus =
  | 'EXPORTED'
  | 'PREVIEWED'
  | 'APPLIED'
  | 'REVERTED'
  | 'DISCARDED';

/** Thay đổi đã lưu trong lô; `applied` ghi sau khi áp dụng. */
export interface ReconciliationStoredChange {
  id: string;
  applied?: boolean;
}

/** File kết quả đã lưu, ghi trong `snapshot.resultFile`. */
export interface ReconciliationResultFile {
  attachmentId: string;
  fileName: string;
}

/** Số thay đổi đã áp của danh sách thay đổi. */
export const countApplied = (changes: readonly unknown[]): number =>
  changes.filter((c) => (c as ReconciliationStoredChange)?.applied === true)
    .length;
