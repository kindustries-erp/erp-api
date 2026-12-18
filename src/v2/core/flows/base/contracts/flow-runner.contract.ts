import type { EntityManager } from 'typeorm';

import type { Balance, FlowCommandMeta, FlowIssue } from './flow.contract';

/** Ngữ cảnh của một lệnh đang chạy trong transaction. */
export interface FlowContext<TEvent> {
  manager: EntityManager;
  /** Chỉ gom sự kiện; sự kiện được phát sau commit. */
  emit: (event: TEvent) => void;
  /** Lỗi và cảnh báo của lệnh; flow thêm bằng `issues.push(issue(...))`. */
  issues: FlowIssue[];
  dryRun: boolean;
}

/** Một lệnh ghi: tên, thông tin chung và nội dung. */
export interface FlowCommand {
  /** Tên ổn định, tối đa 60 ký tự, ví dụ `netoff.apply`. */
  operation: string;
  meta: FlowCommandMeta;
  /**
   * Toàn bộ nội dung quyết định kết quả (body và id trên route). Dùng để phát hiện một khóa
   * idempotency bị dùng lại cho lệnh khác.
   */
  payload: unknown;
}

/** Phần nghiệp vụ mà `work` trả về; `AbstractFlow` bọc thành `FlowResult`. */
export interface FlowOutcome<T> {
  data: T;
  balances?: Balance[];
}

export type FlowWork<TEvent, T> = (
  context: FlowContext<TEvent>,
) => Promise<FlowOutcome<T>>;

/** Nhận cả lô sự kiện của một lệnh đã commit. */
export interface FlowEventPort<TEvent> {
  publish(events: TEvent[]): Promise<void>;
}

/** Cho flow chưa phát sự kiện nào. */
export const NO_FLOW_EVENTS: FlowEventPort<never> = {
  publish: () => Promise.resolve(),
};
