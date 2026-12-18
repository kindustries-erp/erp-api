import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { GdtDirection } from '@/v2/core/einvoice-gdt-core';

export const INVOICE_SYNC_RUNNING = 'INVOICE_SYNC_RUNNING';

export const lockKey = (direction: GdtDirection) =>
  `einvoice-gdt-sync:${direction}`;

/**
 * Chống chạy chồng giữa cron và lệnh tay: `pg_try_advisory_lock` theo chiều IN/OUT, giữ trên một
 * kết nối riêng đến khi lượt (cả phần tải chi tiết chạy nền) kết thúc. Khóa đang bị giữ thì 409.
 */
@Injectable()
export class EinvoiceSyncLock {
  constructor(private readonly dataSource: DataSource) {}

  acquire(direction: GdtDirection): Promise<() => Promise<void>> {
    return this.acquireKey(
      lockKey(direction),
      `Đang có lượt đồng bộ hóa đơn ${direction === 'IN' ? 'mua vào' : 'bán ra'} khác, vui lòng chờ.`,
    );
  }

  /** Khóa theo key tùy ý (ví dụ `einvoice-original-pdf:IN`); đang bị giữ thì 409 với `busyMessage`. */
  async acquireKey(
    key: string,
    busyMessage: string,
  ): Promise<() => Promise<void>> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      const rows = await runner.query(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS ok',
        [key],
      );
      if (!rows?.[0]?.ok) {
        throw new ConflictException({
          code: INVOICE_SYNC_RUNNING,
          message: busyMessage,
        });
      }
    } catch (err) {
      await runner.release();
      throw err;
    }

    let released = false;
    return async () => {
      if (released) return;
      released = true;
      try {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
      } finally {
        await runner.release();
      }
    };
  }
}
