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

/*
 * Đối chiếu theo thực thể (vd. phiếu thu chi của một phiếu dịch vụ): mỗi dòng file là một thực thể
 * có sẵn hoặc một thực thể mới cần tạo. Nhóm (`groupId`) là chủ của thực thể (vd. phiếu dịch vụ).
 */

/** Thực thể có sẵn lúc tải file. */
export interface ReconEntitySnapshot {
  entityId: string;
  groupId: string;
  fields: ReconFields;
}

/** Dòng file khớp một thực thể có sẵn. */
export interface ReconEntityRow {
  rowNumber: number;
  entityId: string;
  groupId: string;
  fields: ReconFields;
}

/** Dòng file không có thực thể: đề nghị tạo mới. */
export interface ReconCreateRow {
  rowNumber: number;
  groupId: string;
  fields: ReconFields;
}

export interface ReconEntityCurrent {
  /** Thực thể còn hiệu lực → giá trị hiện tại; không có = đã mất (hủy, xóa, chuyển nhóm). */
  entities: Map<string, ReconFields>;
  /** Nhóm → id các thực thể còn hiệu lực hiện tại. */
  groups: Map<string, string[]>;
}

export type ReconEntityChangeKind = 'CREATE' | 'MISMATCH' | 'MISSING';

export interface ReconEntityChange {
  id: string;
  kind: ReconEntityChangeKind;
  groupId: string;
  entityId: string | null;
  field: string | null;
  before: string | null;
  after: string | null;
  current: string | null;
  /**
   * CREATE: nhóm đã đổi thực thể sau lúc tải (dễ tạo trùng). MISMATCH: ô đó đã đổi trên hệ thống.
   * MISSING: thực thể đã mất trên hệ thống. Xung đột thì mặc định không chọn.
   */
  conflict: boolean;
  rowNumber: number | null;
  /** CREATE: toàn bộ giá trị của dòng mới. */
  fields: ReconFields | null;
}
