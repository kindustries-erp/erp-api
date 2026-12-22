/**
 * Hợp đồng chung của mọi lệnh ghi trong `core/flows`: mọi flow nhận cùng kiểu thông tin lệnh và trả
 * cùng một dạng kết quả, nên web chỉ cần một bộ type và component. Phần riêng của flow nằm trong `data`.
 */

/** Tham chiếu chứng từ, thay cho các id đặt tên tự do (`sourceId`, `voucherId`, `caseId`...). */
export interface DocumentRef {
  /** Loại chứng từ do flow hoặc module định nghĩa, ví dụ `INVOICE`. */
  type: string;
  id: string;
  /** Mã hiển thị; null khi không tra được. */
  code: string | null;
}

/** Số dư của một chứng từ sau lệnh: tiền hoặc số lượng. */
export interface Balance {
  ref: DocumentRef;
  total: number;
  /** Đã dùng trước lệnh này (đã trừ các dòng bị đảo trong lệnh). */
  used: number;
  /** Phần lệnh này thêm vào; âm khi lệnh chỉ trả lại. */
  adding: number;
  /** `total - used - adding`; âm nghĩa là vượt. */
  remaining: number;
}

export type FlowIssueSeverity = 'error' | 'warning';

/** Một lỗi hoặc cảnh báo. Có `error` thì lệnh không được ghi. */
export interface FlowIssue {
  /** Mã ổn định để web và test nhận diện, ví dụ `OVER_TARGET`. */
  code: string;
  severity: FlowIssueSeverity;
  /** Câu hiển thị cho người dùng. */
  message: string;
  ref: DocumentRef | null;
  /** Số dòng trong file hoặc trong lệnh, đếm từ 1. */
  rowNumber: number | null;
}

export interface FlowResult<T> {
  /** Tên lệnh, trùng `operation` của khóa idempotency, ví dụ `netoff.apply`. */
  operation: string;
  /** true: đã chạy thử rồi rollback, không ghi gì. */
  dryRun: boolean;
  /** true: khóa idempotency đã ghi trước đó, đây là kết quả đã lưu. */
  replayed: boolean;
  data: T;
  balances: Balance[];
  issues: FlowIssue[];
}

/** Thông tin chung của một lệnh ghi. */
export interface FlowCommandMeta {
  actorId: string | null;
  /** Lấy từ header `Idempotency-Key`; null khi lệnh chạy nội bộ, không qua HTTP. */
  idempotencyKey: string | null;
  dryRun: boolean;
  note: string | null;
}
