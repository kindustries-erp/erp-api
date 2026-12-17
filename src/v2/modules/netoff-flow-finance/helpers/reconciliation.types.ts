import type {
  ReconChange,
  ReconSnapshotRow,
} from '@/v2/core/reconciliation-file-core';

export type ReconDirection = 'IN' | 'OUT';

/** Nhãn quản trị sửa được trong file. */
export const RECON_FIELDS = [
  'partnerId',
  'classification',
  'purpose',
  'branchIds',
  'note',
] as const;
export type ReconField = (typeof RECON_FIELDS)[number];

/** Ô khóa của một dòng tiền, đúng như đã ghi ra file. */
export interface ReconLockedCells {
  code: string;
  date: string;
  description: string;
  counterparty: string;
  moneyIn: number;
  moneyOut: number;
  netted: number;
  remaining: number;
}

export interface ReconEntity {
  id: string;
  direction: ReconDirection;
  locked: ReconLockedCells;
  /** Chữ đã ghi ra các cột nhãn. */
  texts: Record<ReconField, string>;
}

/** Ảnh chụp lúc tải: nguồn sự thật để khớp file upload, người dùng không sửa được. */
export interface ReconExportSnapshot {
  rows: ReconSnapshotRow[];
  entities: Record<string, ReconEntity>;
  /** Nhãn trong dropdown → id. */
  invoices: Record<string, { id: string; direction: ReconDirection }>;
  partners: Record<string, string>;
  branches: Record<string, string>;
}

/** Thay đổi kèm chữ hiển thị để màn xác nhận và lịch sử đọc được. */
export interface ReconStoredChange extends ReconChange {
  entityCode: string;
  linkCode: string | null;
  beforeLabel: string | null;
  afterLabel: string | null;
  currentLabel: string | null;
}

export interface ReconSourceRow {
  id: string;
  code: string;
  date: string;
  description: string;
  counterparty: string;
  money_in: number;
  money_out: number;
  partner_id: string | null;
  classification: string | null;
  purpose: string | null;
  branch_ids: string[];
  note: string | null;
}

export interface ReconPairRow {
  source_id: string;
  target_id: string;
  amount: number;
  /** Id các dòng sổ còn hiệu lực của cặp, để đảo. */
  ids: string[];
  note: string | null;
}

export interface ReconInvoiceRow {
  id: string;
  cash_direction: ReconDirection;
  code: string;
  partner_name: string | null;
  remaining: number;
}

export interface ReconOptionRow {
  id: string;
  label: string;
}
