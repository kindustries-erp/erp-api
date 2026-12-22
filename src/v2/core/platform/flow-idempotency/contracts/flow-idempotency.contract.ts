import type { EntityManager } from 'typeorm';

/** Khóa chống ghi trùng của một lệnh. Khóa chỉ có nghĩa trong một `operation`. */
export interface IdempotencyClaim {
  operation: string;
  key: string;
  actorId: string | null;
  /** Dấu nội dung lệnh, dựng bằng `hashRequest`. */
  requestHash: string;
}

/** Kho khóa chống ghi trùng. Cả hai hàm chạy trong transaction của lệnh. */
export interface FlowIdempotencyPort {
  /**
   * Giữ khóa. Chưa có thì trả null; đã có thì trả kết quả đã lưu.
   * Cùng khóa mà khác người gửi hoặc khác nội dung thì ném 409.
   * Lệnh khác đang giữ cùng khóa thì phải chờ lệnh đó kết thúc.
   */
  claim(manager: EntityManager, claim: IdempotencyClaim): Promise<unknown>;
  /** Lưu kết quả cho khóa đã giữ. */
  save(
    manager: EntityManager,
    claim: IdempotencyClaim,
    result: unknown,
  ): Promise<void>;
}
