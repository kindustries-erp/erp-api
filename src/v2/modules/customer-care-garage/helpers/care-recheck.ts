import type { CareMessageStatus } from '../entities/customer-care.enums';

/** Kết quả kiểm lại điều kiện ngay trước khi gửi một tin. */
export type CareRecheck =
  | { ok: true; phone: string; templateData: Record<string, string> }
  | {
      ok: false;
      status: CareMessageStatus;
      reason: string;
      scheduledAt?: Date;
    };
