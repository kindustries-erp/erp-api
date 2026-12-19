import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { GdtDirection } from '@/v2/core/engines/einvoice-gdt';

export const INVOICE_SYNC_RUNNING = 'INVOICE_SYNC_RUNNING';

export const lockKey = (direction: GdtDirection) =>
  `einvoice-gdt-sync:${direction}`;

/**
 * Chống chạy chồng giữa cron và lệnh tay: `pg_try_advisory_lock` theo chiều IN/OUT, giữ trên một
 * kết nối riêng đến khi lượt (cả phần tải chi tiết chạy nền) kết thúc. Khóa đang bị giữ thì 409.
 */
@Injectable()
export class EinvoiceSyncLock {
  /** Lượt đang giữ từng khóa trong tiến trình này, để 409 trả đúng `runId` (kể cả hook trong lượt cha). */
  private readonly holders = new Map<string, string>();

  constructor(private readonly dataSource: DataSource) {}

  acquire(
    direction: GdtDirection,
    runId?: string,
  ): Promise<() => Promise<void>> {
    return this.acquireKey(
      lockKey(direction),
      `Đang có lượt đồng bộ hóa đơn ${direction === 'IN' ? 'mua vào' : 'bán ra'} khác, vui lòng chờ.`,
      runId,
    );
  }

  /**
   * Khóa theo key tùy ý (ví dụ `einvoice-original-pdf:IN`); đang bị giữ thì 409 với `busyMessage`,
   * kèm `runId` của lượt giữ khóa nếu lượt đó chạy trong tiến trình này.
   */
  async acquireKey(
    key: string,
    busyMessage: string,
    runId?: string,
  ): Promise<() => Promise<void>> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      const rows = await runner.query(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS ok',
        [key],
      );
      if (!rows?.[0]?.ok) {
        const holder = this.holders.get(key);
        throw new ConflictException({
          code: INVOICE_SYNC_RUNNING,
          message: busyMessage,
          ...(holder ? { runId: holder } : {}),
        });
      }
    } catch (err) {
      await runner.release();
      throw err;
    }
    if (runId) this.holders.set(key, runId);

    let released = false;
    return async () => {
      if (released) return;
      released = true;
      if (runId && this.holders.get(key) === runId) this.holders.delete(key);
      try {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
      } finally {
        await runner.release();
      }
    };
  }
}
