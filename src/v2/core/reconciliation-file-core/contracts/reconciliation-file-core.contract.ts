/**
 * Hợp đồng lõi đối chiếu bằng file: so ba chiều giữa ảnh chụp lúc tải, file upload và số liệu
 * hiện tại. "entity" là dòng chính (vd. dòng tiền), "link" là khoản gắn vào nó (vd. hóa đơn).
 */
export type ReconFields = Record<string, string | null>;

export interface ReconSnapshotRow {
  /** Khóa dòng ghi trong cột ẩn của file. */
  key: number;
  entityId: string;
  linkId: string | null;
  amount: number | null;
  /** Nhãn của entity; giống nhau trên mọi dòng cùng entity. */
  fields: ReconFields;
}

export interface ReconUploadedRow {
  rowNumber: number;
  /** null: dòng người dùng tự thêm. */
  key: number | null;
  entityId: string;
  linkId: string | null;
  amount: number | null;
  note: string | null;
  fields: ReconFields;
}

export interface ReconCurrent {
  /** `${entityId}|${linkId}` → số hiện tại. */
  links: Map<string, number>;
  fields: Map<string, ReconFields>;
}

export type ReconChangeKind =
  | 'LINK_ADD'
  | 'LINK_CHANGE'
  | 'LINK_REMOVE'
  | 'FIELD';

export interface ReconChange {
  id: string;
  kind: ReconChangeKind;
  entityId: string;
  linkId: string | null;
  field: string | null;
  /** Giá trị lúc tải file. */
  before: string | null;
  /** Giá trị người dùng muốn. */
  after: string | null;
  /** Giá trị hệ thống lúc so. */
  current: string | null;
  /** Hệ thống đã đổi đúng ô này sau khi tải: mặc định không chọn. */
  conflict: boolean;
  rowNumber: number | null;
  note: string | null;
}

export interface ReconRowError {
  rowNumber: number;
  message: string;
}

export interface ReconDiff {
  changes: ReconChange[];
  errors: ReconRowError[];
}
