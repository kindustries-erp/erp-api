/** Sheet sinh ra dòng xem trước. `RECON`, `INVOICE` chỉ có ở file tải từ bản cũ. */
export type ReconciliationGarageReviewSheet = 'WORK' | 'RECON' | 'INVOICE';

/**
 * Trạng thái một dòng file trong drawer xem trước.
 * CREATE/LINK chọn được; WARNING chọn được nhưng mặc định không chọn; còn lại chỉ xem.
 */
export type ReconciliationGarageReviewStatus =
  | 'ERROR'
  | 'WARNING'
  | 'CREATE'
  | 'LINK'
  | 'MISMATCH'
  | 'MISSING'
  | 'UNCHANGED';

export type ReconciliationGarageReviewLevel = 'ERROR' | 'WARNING' | 'INFO';

export interface ReconciliationGarageReviewMessage {
  level: ReconciliationGarageReviewLevel;
  text: string;
  hint: string | null;
}

export type ReconciliationGarageReviewCells = Record<
  string,
  string | number | null
>;

export interface ReconciliationGarageReviewRow {
  /** `<sheet>:<số dòng>`; dòng bị xóa khỏi file: `missing:<id thay đổi>`. */
  id: string;
  sheet: ReconciliationGarageReviewSheet;
  /** null: dòng bị xóa khỏi file. */
  rowNumber: number | null;
  status: ReconciliationGarageReviewStatus;
  /** Id các thay đổi sinh từ dòng này (chọn dòng = chọn các thay đổi này). */
  changeIds: string[];
  /** Ô đọc từ file (dòng bị xóa: ô lúc tải file). */
  cells: ReconciliationGarageReviewCells;
  /** Phiếu có sẵn: ô đang có trên hệ thống; null khi phiếu mới hoặc phiếu đã mất. */
  current: ReconciliationGarageReviewCells | null;
  messages: ReconciliationGarageReviewMessage[];
}

export interface ReconciliationGarageReviewGroupCounts {
  error: number;
  warning: number;
  change: number;
}

export interface ReconciliationGarageReviewGroup {
  /** null: dòng không xác định được PDV. */
  caseId: string | null;
  caseCode: string;
  plate: string;
  customer: string;
  outstanding: number | null;
  counts: ReconciliationGarageReviewGroupCounts;
  rows: ReconciliationGarageReviewRow[];
}

export type ReconciliationGarageReviewCounts = Record<
  Lowercase<ReconciliationGarageReviewStatus>,
  number
> & { cases: number; rows: number };

export interface ReconciliationGarageReview {
  groups: ReconciliationGarageReviewGroup[];
  counts: ReconciliationGarageReviewCounts;
}
