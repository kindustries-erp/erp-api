/**
 * Hợp đồng lõi cấn trừ: nguồn (tiền) ↔ đích (khoản được thanh toán). Lõi không biết bảng nào;
 * module con cắm adapter cho nguồn, từng loại đích, sổ phân bổ và (nếu cần) cầu sang dữ liệu cũ.
 * Mọi số tiền tính bằng đồng, tối đa 2 số lẻ.
 */
import type { EntityManager } from 'typeorm';

import type {
  Balance,
  DocumentRef,
  FlowEventPort,
  FlowIssue,
} from '@/v2/core/flows/base';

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
  /** Lời báo khi không thấy nguồn; bỏ trống là "Không tìm thấy dòng tiền". */
  readonly notFoundMessage?: string;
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
    meta: { actorId: string | null; note: string | null },
  ): Promise<void>;
}

export interface NetoffCommand {
  lines: NetoffLine[];
  /** Id phân bổ cần đảo. Đảo chạy trước khi kiểm và ghi `lines` (đổi số = đảo + ghi mới). */
  reversalIds: string[];
}

/** Tham số của lệnh chạy nội bộ (vd. áp file đối chiếu); route HTTP không truyền. */
export interface NetoffOptions {
  /** Lô file đối chiếu chứa lệnh này. */
  batchId?: string | null;
  /** Trần số dòng (gồm dòng đảo) của lệnh; bỏ trống là `MAX_NETOFF_LINES`. */
  maxLines?: number;
}

export type NetoffIssueCode =
  | 'NO_LINES'
  | 'TOO_MANY_LINES'
  | 'MISSING_KEY'
  | 'UNSUPPORTED_TARGET'
  | 'INVALID_AMOUNT'
  | 'DUPLICATE_LINE'
  | 'BLOCKED_SOURCE'
  | 'BLOCKED_TARGET'
  | 'DIRECTION_MISMATCH'
  | 'OVER_TARGET'
  | 'OVER_SOURCE'
  | 'PARTIAL_NOT_ALLOWED';

export interface NetoffEvaluation {
  /** `rowNumber` là thứ tự dòng trong `lines`, đếm từ 1. */
  issues: FlowIssue[];
  /** Nguồn trước, đích sau. Nguồn cấn vào nhiều pool thì mỗi pool một số dư. */
  balances: Balance[];
}

export interface NetoffCreated {
  /** Id phân bổ, dùng để đảo. */
  id: string;
  source: DocumentRef;
  target: DocumentRef;
  amount: number;
}

/** `data` của `FlowResult` cho lệnh cấn và lệnh đảo. */
export interface NetoffResultData {
  /** Rỗng khi chạy thử: chưa có phân bổ nào để trỏ tới. */
  created: NetoffCreated[];
  reversedIds: string[];
}

/** Một sự kiện nghiệp vụ phát SAU khi transaction đã commit. */
export interface NetoffFlowEvent {
  type: 'NETOFF_ALLOCATED' | 'NETOFF_REVERSED';
  documentType: string;
  documentId: string;
  actorId?: string | null;
  payload: { targetType: string; targetId: string; amount: number };
}

/** Việc sau commit, nhận cả lô sự kiện của một lệnh (để gộp theo nguồn). */
export type NetoffFlowEventPort = FlowEventPort<NetoffFlowEvent>;
