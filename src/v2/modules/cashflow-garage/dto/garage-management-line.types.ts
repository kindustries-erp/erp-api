import type { PaginationMeta } from '@/common/utils/paginated-result';

export type ManagementLineSource = 'BANK' | 'CASH';

/** Dòng sao kê hoặc sổ quỹ nhìn từ một phiếu thu chi garage. */
export interface GarageManagementLine {
  id: string;
  voucherCode: string;
  sourceType: ManagementLineSource;
  transDate: string | null;
  amount: number;
  /** Phần chưa có phiếu garage nào khác dùng (không tính phiếu đang xem). */
  remainingAmount: number;
  correspondentName: string | null;
  description: string | null;
  /** Tài khoản công ty của dòng sao kê; null với sổ quỹ. */
  bankAccountId: string | null;
}

export interface GarageManagementCandidate extends GarageManagementLine {
  /** Phần còn lại bằng số tiền phiếu, ngày gần nhau và đúng nguồn theo hình thức thanh toán. */
  isMatch: boolean;
  /** Còn đủ tiền để gắn phiếu. */
  selectable: boolean;
}

export interface GarageManagementCandidatesResponse {
  items: GarageManagementCandidate[];
  pagination: PaginationMeta;
}

export interface GarageManagementLinkView {
  linked: boolean;
  /** Null khi chưa gắn, dòng đã xóa, hoặc người xem không có quyền với nguồn của dòng. */
  line: GarageManagementLine | null;
  /** Nguồn tiền người dùng được xem; rỗng thì không gắn, gỡ được. */
  sources: ManagementLineSource[];
  /** Số dòng khớp tốt; 0 khi phiếu đã gắn, đã hủy hoặc không có quyền nguồn. */
  suggestionCount: number;
  /** Phiếu chi theo đơn mua đã chi: gắn thì dòng tiền hạch toán thay phiếu. */
  affectsPosting: boolean;
}
