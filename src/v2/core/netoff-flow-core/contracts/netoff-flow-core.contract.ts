/**
 * Hợp đồng lõi cấn trừ: nguồn (tiền) ↔ đích (khoản được thanh toán). Lõi không biết bảng nào;
 * module con cắm adapter cho nguồn, từng loại đích, sổ phân bổ và (nếu cần) cầu sang dữ liệu cũ.
 * Mọi số tiền tính bằng đồng, tối đa 2 số lẻ.
 */
import type { EntityManager } from 'typeorm';

export type NetoffDirection = 'IN' | 'OUT';

export interface NetoffSource {
  id: string;
  code: string;
  direction: NetoffDirection;
  amount: number;
  blockedReason?: string | null;
}

export interface NetoffTarget {
  id: string;
  code: string;
  direction: NetoffDirection;
  /** Số phải thanh toán sau các khoản bù trừ ngoài sổ (vd. hóa đơn điều chỉnh). */
  payable: number;
  blockedReason?: string | null;
}

export interface NetoffSourcePort {
  readonly sourceType: string;
  /** Khóa dòng nguồn (FOR UPDATE) theo thứ tự id. Dòng không thấy thì không trả về. */
  lock(manager: EntityManager, ids: string[]): Promise<NetoffSource[]>;
}

export interface NetoffTargetPort {
  readonly targetType: string;
  /** Hạn mức tiền của nguồn mà loại đích này tiêu. */
  readonly pool: string;
  /** true: mỗi lần cấn phải đúng cả số còn lại của đích. */
  readonly allOrNothing: boolean;
  lock(manager: EntityManager, ids: string[]): Promise<NetoffTarget[]>;
}

export interface NetoffLine {
  sourceId: string;
  targetType: string;
  targetId: string;
  amount: number;
  /** Ghi chú riêng của dòng; không có thì dùng ghi chú của lệnh. */
  note?: string | null;
}

export interface NetoffPair {
  sourceId: string;
  targetType: string;
  targetId: string;
}

export interface NetoffAllocationRecord extends NetoffPair {
  id: string;
  sourceType: string;
  pool: string;
  amount: number;
  idempotencyKey: string;
  origin: string;
  note: string | null;
  reversedAt: Date | null;
  reversalOfId: string | null;
}

export interface NetoffNewAllocation extends NetoffLine {
  sourceType: string;
  pool: string;
  idempotencyKey: string;
  note: string | null;
  actorId: string | null;
  batchId: string | null;
}

/** Sổ phân bổ. "Còn hiệu lực" = chưa đảo và không phải dòng đảo. */
export interface NetoffLedgerPort {
  findByIds(
    manager: EntityManager,
    ids: string[],
  ): Promise<NetoffAllocationRecord[]>;
  findByKeys(
    manager: EntityManager,
    keys: string[],
  ): Promise<NetoffAllocationRecord[]>;
  /** Tổng còn hiệu lực theo `${sourceId}|${pool}`. */
  usedBySource(
    manager: EntityManager,
    sourceType: string,
    sourceIds: string[],
  ): Promise<Map<string, number>>;
  /** Tổng còn hiệu lực theo id đích của một loại đích. */
  usedByTarget(
    manager: EntityManager,
    targetType: string,
    targetIds: string[],
  ): Promise<Map<string, number>>;
  apply(
    manager: EntityManager,
    rows: NetoffNewAllocation[],
  ): Promise<NetoffAllocationRecord[]>;
  reverse(
    manager: EntityManager,
    ids: string[],
    meta: { actorId: string | null; reason: string | null },
  ): Promise<void>;
}

/** Cầu sang dữ liệu cấn trừ cũ (tùy chọn). Gỡ khi hệ cũ ngừng ghi. */
export interface NetoffBridgePort {
  /** Id đích (theo loại) mà dữ liệu cũ đang gắn với các nguồn này, để khóa cùng lúc. */
  relatedTargetIds(
    manager: EntityManager,
    sourceIds: string[],
  ): Promise<Map<string, string[]>>;
  /** Kéo các cặp cũ của đúng nguồn/đích đã khóa vào sổ. Trả số cặp đã chỉnh. */
  syncBeforeWrite(
    manager: EntityManager,
    scope: { sourceIds: string[]; targetIds: Map<string, string[]> },
  ): Promise<number>;
  /** Soi tổng còn hiệu lực của từng cặp sang dữ liệu cũ, cùng transaction. */
  mirror(manager: EntityManager, pairs: NetoffPair[]): Promise<void>;
}

export interface NetoffCommand {
  lines: NetoffLine[];
  /** Id phân bổ cần đảo. Đảo chạy trước khi kiểm và ghi `lines` (đổi số = đảo + ghi mới). */
  reversalIds: string[];
}

export interface NetoffMeta {
  actorId: string | null;
  /** Bắt buộc khi có `lines`: gửi lại cùng khóa thì không ghi lần hai. */
  idempotencyKey?: string;
  note?: string | null;
  reason?: string | null;
  /** Lô file đối chiếu chứa lệnh này. */
  batchId?: string | null;
  /** Trần số dòng (gồm dòng đảo) của lệnh; bỏ trống là `MAX_NETOFF_LINES`. */
  maxLines?: number;
}

export type NetoffErrorCode =
  | 'INVALID_AMOUNT'
  | 'DUPLICATE_LINE'
  | 'BLOCKED_SOURCE'
  | 'BLOCKED_TARGET'
  | 'DIRECTION_MISMATCH'
  | 'OVER_TARGET'
  | 'OVER_SOURCE'
  | 'PARTIAL_NOT_ALLOWED';

export interface NetoffError {
  code: NetoffErrorCode;
  message: string;
  sourceId: string;
  targetId: string;
}

export interface NetoffSourceBalance {
  sourceId: string;
  code: string;
  pool: string;
  amount: number;
  /** Đã cấn trước lệnh này (sau khi trừ các dòng đảo trong lệnh). */
  used: number;
  adding: number;
  remaining: number;
}

export interface NetoffTargetBalance {
  targetType: string;
  targetId: string;
  code: string;
  payable: number;
  used: number;
  adding: number;
  remaining: number;
}

export interface NetoffEvaluation {
  errors: NetoffError[];
  sources: NetoffSourceBalance[];
  targets: NetoffTargetBalance[];
}

export interface NetoffOutcome extends NetoffEvaluation {
  created: NetoffAllocationRecord[];
  reversedIds: string[];
  /** true: khóa idempotent đã ghi trước đó, lần này không ghi gì. */
  replayed: boolean;
  /** Số cặp dữ liệu cũ được kéo vào sổ trong lệnh này. */
  legacySynced: number;
}

/** Một sự kiện nghiệp vụ phát SAU khi transaction đã commit. */
export interface NetoffFlowEvent {
  type: 'NETOFF_ALLOCATED' | 'NETOFF_REVERSED';
  documentType: string;
  documentId: string;
  actorId?: string | null;
  payload: { targetType: string; targetId: string; amount: number };
}

/**
 * Việc sau commit, nhận cả lô sự kiện của một transaction (để gộp theo nguồn).
 * Lỗi chỉ được ghi log, không làm hỏng transaction đã commit.
 */
export interface NetoffFlowEventPort {
  publish(events: NetoffFlowEvent[]): Promise<void>;
}
