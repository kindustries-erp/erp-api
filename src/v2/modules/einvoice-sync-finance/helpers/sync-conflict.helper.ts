import { ConflictException } from '@nestjs/common';

import type { EinvoiceSyncRunKind } from '../entities/einvoice-sync-run.types';
import { INVOICE_SYNC_RUNNING } from '../services/einvoice-sync-lock.service';

type RunningLookup = {
  findRunningId(
    kinds: EinvoiceSyncRunKind[],
    direction: string,
  ): Promise<string | null>;
};

/**
 * Chạy lệnh khởi động một lượt; nếu bị khóa vì đang có lượt cùng chiều (409 `INVOICE_SYNC_RUNNING`)
 * thì trả 409 kèm `runId` của lượt đang chạy để web nối vào theo dõi. Ưu tiên `runId` khóa đã biết
 * (lượt giữ khóa, kể cả hook PDF chạy trong lượt `gdt-range`), không có mới tra bảng lượt.
 */
export async function withRunningRunId<T>(
  start: () => Promise<T>,
  lookup: RunningLookup,
  kinds: EinvoiceSyncRunKind[],
  direction: string,
): Promise<T> {
  try {
    return await start();
  } catch (err) {
    if (!(err instanceof ConflictException)) throw err;
    const body = err.getResponse() as {
      code?: string;
      message?: string;
      runId?: string;
    };
    if (body?.code !== INVOICE_SYNC_RUNNING) throw err;
    if (body.runId) throw err;
    const runId = await lookup
      .findRunningId(kinds, direction)
      .catch(() => null);
    throw new ConflictException({ ...body, runId });
  }
}
