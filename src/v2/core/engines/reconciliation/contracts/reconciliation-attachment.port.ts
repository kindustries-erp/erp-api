import type { FileOwnerType } from '../../../platform/file-attachments';

/** Token DI của cổng lưu file lô đối chiếu (cài ở module file đính kèm). */
export const RECONCILIATION_ATTACHMENT_PORT = Symbol(
  'RECONCILIATION_ATTACHMENT_PORT',
);

export interface ReconciliationAttachment {
  id: string;
  fileName: string;
  fileKey: string;
}

export interface ReconciliationAttachmentUpload {
  ownerType: FileOwnerType;
  ownerId: string;
  fileName: string;
  buffer: Buffer;
  userId: string | null;
}

export interface ReconciliationAttachmentLookup {
  ownerType: FileOwnerType;
  ownerId: string;
  /** Tìm theo id (file gốc, file kết quả đã ghi vào lô). */
  id?: string;
  /** Tìm file còn hiệu lực theo tên (file kết quả đã upload mà chưa ghi vào lô). */
  fileName?: string;
}

/**
 * Cổng lưu và đọc file Excel của lô đối chiếu. Core không import module file đính kèm;
 * module đó cài cổng này (`ReconciliationAttachmentAdapter`).
 */
export interface ReconciliationAttachmentPort {
  upload(
    input: ReconciliationAttachmentUpload,
  ): Promise<ReconciliationAttachment>;
  find(
    lookup: ReconciliationAttachmentLookup,
  ): Promise<ReconciliationAttachment | null>;
  download(fileKey: string): Promise<Buffer>;
}
