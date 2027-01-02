import type { ReconChange } from '@/v2/core/engines/reconciliation';

export type ReconDirection = 'IN' | 'OUT';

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

export interface ReconOptionRow {
  id: string;
  label: string;
}
