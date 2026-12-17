import type { EntityManager } from 'typeorm';

/**
 * Hợp đồng lõi orchestrator cashflow-links-flow-core: liên kết dòng tiền ↔ chứng từ đích
 * (hóa đơn, ...) CHỈ ở mức tra cứu: không cấn trừ, không trừ công nợ, không sinh bút toán.
 * Lõi không biết bảng cụ thể: module con khai báo cổng rồi nối vào service của nó.
 */

/** Một sự kiện nghiệp vụ phát SAU khi transaction đã commit. */
export interface CashflowLinksFlowEvent {
  /** Loại sự kiện: CASHFLOW_LINKED, CASHFLOW_UNLINKED. */
  type: string;
  documentType: string;
  documentId: string;
  actorId?: string | null;
  payload?: Record<string, unknown>;
}

/** Cổng phát sự kiện. Lỗi phát chỉ được ghi log, không làm hỏng transaction đã commit. */
export interface CashflowLinksFlowEventPort {
  publish(event: CashflowLinksFlowEvent): Promise<void>;
}

/** Chiều tiền: IN = thu, OUT = chi. */
export type CashflowLinkDirection = 'IN' | 'OUT';

/** Một cặp cần link: dòng tiền ↔ chứng từ đích. */
export interface CashflowLinkPair {
  voucherId: string;
  targetId: string;
}

/** Dòng tiền đã khóa (`pessimistic_write`) để link. */
export interface CashflowLinkVoucher {
  id: string;
  voucherCode: string;
  direction: CashflowLinkDirection;
  amount: number;
  /** Ngày giao dịch theo giờ VN, YYYY-MM-DD. */
  transDate: string;
  partnerId: string | null;
  branchIds: string[];
}

/** Chứng từ đích đã khóa. `blockedReason` khác null thì không được link. */
export interface CashflowLinkTarget {
  id: string;
  code: string;
  direction: CashflowLinkDirection | null;
  amount: number;
  issueDate: string | null;
  partnerId: string | null;
  blockedReason: string | null;
}

/** Thông tin chung của một lần link/gỡ link. */
export interface CashflowLinkMeta {
  actorId: string | null;
  /** Chi nhánh header: null = không giới hạn (quyền toàn hệ thống). */
  branchId: string | null;
  note?: string | null;
  source?: string;
}

export interface CashflowLinkResult {
  linked: CashflowLinkPair[];
  /** Cặp đã có link còn hiệu lực: bỏ qua, không báo lỗi (idempotent). */
  skipped: CashflowLinkPair[];
}

/** Cổng dòng tiền. Khóa theo thứ tự id; thiếu hoặc ngoài phạm vi chi nhánh thì ném 404. */
export interface CashflowLinkVoucherPort {
  lockVouchers(
    manager: EntityManager,
    ids: string[],
    branchId: string | null,
  ): Promise<CashflowLinkVoucher[]>;
}

/** Cổng chứng từ đích (hóa đơn, ...). Khóa theo thứ tự id; thiếu thì ném 404. */
export interface CashflowLinkTargetPort {
  readonly documentType: string;
  lockTargets(
    manager: EntityManager,
    ids: string[],
  ): Promise<CashflowLinkTarget[]>;
}

/** Cổng lưu link (bảng link-only). Chạy trong transaction của luồng. */
export interface CashflowLinkStorePort {
  findActive(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
  ): Promise<CashflowLinkPair[]>;
  insert(
    manager: EntityManager,
    pairs: CashflowLinkPair[],
    meta: CashflowLinkMeta,
  ): Promise<void>;
  /** Xóa mềm link còn hiệu lực. Trả false nếu không có link nào để gỡ. */
  remove(
    manager: EntityManager,
    pair: CashflowLinkPair,
    meta: CashflowLinkMeta,
  ): Promise<boolean>;
}
