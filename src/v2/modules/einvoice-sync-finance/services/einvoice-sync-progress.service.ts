import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

import type {
  EinvoiceSyncRunKind,
  EinvoiceSyncRunTrigger,
} from '../entities/einvoice-sync-run.types';

/** Bước của một lượt đồng bộ, dùng cho khung terminal trên web. */
export type EinvoiceSyncStage =
  | 'session'
  | 'list'
  | 'store'
  | 'detail'
  | 'xml'
  | 'related'
  | 'hooks'
  | 'import'
  | 'pdf'
  | 'done';

export type EinvoiceSyncLevel = 'info' | 'success' | 'warn' | 'error';

/**
 * Sự kiện tiến trình đồng bộ, cùng dạng SSE `portal/progress` cũ của V1.
 * Các trường từ `runId` trở xuống là tùy chọn: client V1 bỏ qua, client V2 dùng để vẽ terminal.
 */
export type EinvoiceSyncProgressEvent = {
  processId: string;
  type: string;
  total: number;
  current: number;
  message: string;
  completed: boolean;
  /** Hóa đơn đang xử lý, ví dụ `HĐ 1847 · C26MSP · CÔNG TY ABC` */
  currentItem?: string;
  /** Id lượt chạy; route trả kèm để client chỉ nghe đúng lượt của mình. */
  runId?: string;
  stage?: EinvoiceSyncStage;
  level?: EinvoiceSyncLevel;
  invoiceId?: string;
  direction?: string;
  /** Thứ tự dòng trong lượt (1, 2, 3…), do kênh gán; web dùng để nối log mà không trùng. */
  seq?: number;
  kind?: EinvoiceSyncRunKind;
  trigger?: EinvoiceSyncRunTrigger;
  startedBy?: string | null;
  /** Thời điểm phát (ISO). */
  at?: string;
};

/** Giữ bộ đếm `seq` của tối đa ngần này lượt gần nhất (hook có thể ghi tiếp sau dòng kết thúc). */
const MAX_TRACKED_RUNS = 2000;

export const SYNC_PROGRESS_ID = 'sync-progress';

/** Kênh tiến trình dùng chung (cron, route V1, hook sổ phụ tùng). */
@Injectable()
export class EinvoiceSyncProgress {
  readonly progress$ = new Subject<EinvoiceSyncProgressEvent>();
  private readonly seqByRun = new Map<string, number>();

  emit(
    event: Omit<EinvoiceSyncProgressEvent, 'processId' | 'seq' | 'at'> & {
      processId?: string;
    },
  ): void {
    this.progress$.next({
      processId: SYNC_PROGRESS_ID,
      ...event,
      seq: event.runId ? this.nextSeq(event.runId) : undefined,
      at: new Date().toISOString(),
    });
  }

  private nextSeq(runId: string): number {
    const seq = (this.seqByRun.get(runId) ?? 0) + 1;
    // Xóa rồi đặt lại để Map giữ thứ tự dùng gần nhất, lượt cũ nhất nằm đầu.
    this.seqByRun.delete(runId);
    this.seqByRun.set(runId, seq);
    if (this.seqByRun.size > MAX_TRACKED_RUNS) {
      const oldest = this.seqByRun.keys().next().value;
      if (oldest !== undefined) this.seqByRun.delete(oldest);
    }
    return seq;
  }
}
