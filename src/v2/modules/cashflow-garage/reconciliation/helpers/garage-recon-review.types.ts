/** Sheet sinh ra dòng xem trước. */
export type GarageReconReviewSheet = 'RECON' | 'INVOICE';

/**
 * Trạng thái một dòng file trong drawer xem trước.
 * CREATE/LINK chọn được; WARNING chọn được nhưng mặc định không chọn; còn lại chỉ xem.
 */
export type GarageReconReviewStatus =
  | 'ERROR'
  | 'WARNING'
  | 'CREATE'
  | 'LINK'
  | 'MISMATCH'
  | 'MISSING'
  | 'UNCHANGED';

export type GarageReconReviewLevel = 'ERROR' | 'WARNING' | 'INFO';

export interface GarageReconReviewMessage {
  level: GarageReconReviewLevel;
  text: string;
  hint: string | null;
}

export type GarageReconReviewCells = Record<string, string | number | null>;

export interface GarageReconReviewRow {
  /** `<sheet>:<số dòng>`; dòng bị xóa khỏi file: `missing:<id thay đổi>`. */
  id: string;
  sheet: GarageReconReviewSheet;
  /** null: dòng bị xóa khỏi file. */
  rowNumber: number | null;
  status: GarageReconReviewStatus;
  /** Id các thay đổi sinh từ dòng này (chọn dòng = chọn các thay đổi này). */
  changeIds: string[];
  /** Ô đọc từ file (dòng bị xóa: ô lúc tải file). */
  cells: GarageReconReviewCells;
  /** Phiếu có sẵn: ô đang có trên hệ thống; null khi phiếu mới hoặc phiếu đã mất. */
  current: GarageReconReviewCells | null;
  messages: GarageReconReviewMessage[];
}

export interface GarageReconReviewGroupCounts {
  error: number;
  warning: number;
  change: number;
}

export interface GarageReconReviewGroup {
  /** null: dòng không xác định được PDV. */
  caseId: string | null;
  caseCode: string;
  plate: string;
  customer: string;
  outstanding: number | null;
  counts: GarageReconReviewGroupCounts;
  rows: GarageReconReviewRow[];
}

export type GarageReconReviewCounts = Record<
  Lowercase<GarageReconReviewStatus>,
  number
> & { cases: number; rows: number };

export interface GarageReconReview {
  groups: GarageReconReviewGroup[];
  counts: GarageReconReviewCounts;
}
