import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

/**
 * Một dòng log webhook Zalo. Chỉ giữ thông tin để dò sự kiện, không giữ dữ liệu cá nhân
 * (user_id, SĐT, nội dung tin không được ghi).
 */
export interface CareWebhookLogEntry {
  receivedAt: string;
  eventName: string | null;
  result: string;
  reason?: string;
  eventTimestamp?: string;
}

/** File log (JSON Lines) lấy từ `ZALO_WEBHOOK_LOG_FILE`; không đặt thì không ghi file. */
export function careWebhookLogFile(
  read: (key: string) => string | undefined = (key) => process.env[key],
): string | null {
  const file = (read('ZALO_WEBHOOK_LOG_FILE') ?? '').trim();
  return file ? resolve(file) : null;
}

export function toCareWebhookLogLine(entry: CareWebhookLogEntry): string {
  return `${JSON.stringify(entry)}\n`;
}

/** Ghi thêm một dòng; lỗi ghi file không được làm hỏng webhook. */
export async function appendCareWebhookLog(
  file: string,
  entry: CareWebhookLogEntry,
): Promise<boolean> {
  try {
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, toCareWebhookLogLine(entry), 'utf8');
    return true;
  } catch {
    return false;
  }
}
