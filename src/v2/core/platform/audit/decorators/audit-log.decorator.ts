import { SetMetadata } from '@nestjs/common';

export const AUDIT_LOG_META_KEY = 'auditLogMeta';

export interface AuditLogOptions {
  module?: string;
  actionType?: string;
  entityType?: string;
  skip?: boolean;
  /** Chỉ ghi các trường này của body. Dùng cho dữ liệu nhạy cảm như lương. */
  bodyKeys?: readonly string[];
}

export const AuditLog = (options: AuditLogOptions) =>
  SetMetadata(AUDIT_LOG_META_KEY, options);
