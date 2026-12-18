import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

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
};

export const SYNC_PROGRESS_ID = 'sync-progress';

/** Kênh tiến trình dùng chung (cron, route V1, hook sổ phụ tùng). */
@Injectable()
export class EinvoiceSyncProgress {
  readonly progress$ = new Subject<EinvoiceSyncProgressEvent>();

  emit(
    event: Omit<EinvoiceSyncProgressEvent, 'processId'> & {
      processId?: string;
    },
  ): void {
    this.progress$.next({ processId: SYNC_PROGRESS_ID, ...event });
  }
}
