import type { EntityManager } from 'typeorm';

import type { DocumentRef, FlowEventPort } from '@/v2/core/flows/base';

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

/** Nhận cả lô sự kiện của một lệnh đã commit. */
export type CashflowLinksFlowEventPort = FlowEventPort<CashflowLinksFlowEvent>;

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

/** Phần riêng của lệnh link, ngoài `FlowCommandMeta`. */
export interface CashflowLinkOptions {
  /** Chi nhánh header: null = không giới hạn (quyền toàn hệ thống). */
  branchId: string | null;
  /** Nguồn gốc của link, vd. MANUAL hoặc SUGGESTION. */
  source?: string;
}

/** Thông tin ghi kèm vào kho link. */
export interface CashflowLinkWriteMeta {
  actorId: string | null;
  note: string | null;
  source?: string;
}

/** Một cặp trong kết quả: dòng tiền ↔ chứng từ đích. */
export interface CashflowLinkedPair {
  source: DocumentRef;
  target: DocumentRef;
}

/** `data` của lệnh link. */
export interface CashflowLinkResultData {
  linked: CashflowLinkedPair[];
  /** Cặp đã có link còn hiệu lực: bỏ qua, không báo lỗi. */
  skipped: CashflowLinkedPair[];
}

/** `data` của lệnh gỡ link. */
export interface CashflowUnlinkResultData {
  unlinked: CashflowLinkedPair;
}

export type CashflowLinkIssueCode =
  | 'NO_LINES'
  | 'TOO_MANY_LINES'
  | 'BLOCKED_TARGET'
  | 'PAIR_REJECTED';

/** Cổng dòng tiền. Khóa theo thứ tự id; thiếu hoặc ngoài phạm vi chi nhánh thì không trả về. */
export interface CashflowLinkVoucherPort {
  lockVouchers(
    manager: EntityManager,
    ids: string[],
    branchId: string | null,
  ): Promise<CashflowLinkVoucher[]>;
}

/** Cổng chứng từ đích (hóa đơn, ...). Khóa theo thứ tự id; thiếu thì không trả về. */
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
    meta: CashflowLinkWriteMeta,
  ): Promise<void>;
  /** Xóa mềm link còn hiệu lực. Trả false nếu không có link nào để gỡ. */
  remove(
    manager: EntityManager,
    pair: CashflowLinkPair,
    meta: CashflowLinkWriteMeta,
  ): Promise<boolean>;
}
