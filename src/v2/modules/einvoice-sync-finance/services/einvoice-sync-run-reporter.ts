import { randomUUID } from 'crypto';

import type {
  EinvoiceSyncRunKind,
  EinvoiceSyncRunTrigger,
} from '../entities/einvoice-sync-run.types';
import type {
  EinvoiceSyncLevel,
  EinvoiceSyncProgress,
  EinvoiceSyncStage,
} from './einvoice-sync-progress.service';

export interface RunLine {
  stage: EinvoiceSyncStage;
  message: string;
  level?: EinvoiceSyncLevel;
  /** Hóa đơn của dòng này (dạng `formatInvoiceProgressRef`). */
  currentItem?: string;
  invoiceId?: string;
  current?: number;
  total?: number;
}

/** Thông tin lượt, lưu vào `einvoice_sync_runs_finance` ở dòng đầu tiên. */
export interface RunMeta {
  kind?: EinvoiceSyncRunKind;
  trigger?: EinvoiceSyncRunTrigger;
  startedBy?: string | null;
}

/** Hàm báo một bước con, truyền xuống các service con (tải chi tiết, nhập XML). */
export type RunStepReporter = (line: RunLine) => void;

/**
 * Gắn `runId`, chiều và loại tiến trình vào mọi sự kiện của một lượt.
 * Giữ `current/total` gần nhất để các dòng bước con không làm thanh tiến độ nhảy về 0.
 */
export class EinvoiceSyncRunReporter {
  readonly runId: string;
  private current = 0;
  private total = 0;

  constructor(
    private readonly progress: EinvoiceSyncProgress,
    private readonly type: string,
    private readonly direction?: string,
    runId?: string,
    private readonly meta: RunMeta = {},
  ) {
    this.runId = runId ?? randomUUID();
  }

  line(line: RunLine, completed = false): void {
    if (line.current !== undefined) this.current = line.current;
    if (line.total !== undefined) this.total = line.total;
    this.progress.emit({
      type: this.type,
      total: this.total,
      current: this.current,
      message: line.message,
      completed,
      currentItem: line.currentItem,
      runId: this.runId,
      stage: line.stage,
      level: line.level ?? 'info',
      invoiceId: line.invoiceId,
      direction: this.direction,
      kind: this.meta.kind,
      trigger: this.meta.trigger,
      startedBy: this.meta.startedBy ?? null,
    });
  }

  /** Dòng kết thúc lượt (`completed: true`). */
  finish(message: string, level: EinvoiceSyncLevel = 'success'): void {
    this.line({ stage: 'done', message, level }, true);
  }

  /** Hàm gọn để truyền cho service con; dòng con dùng chung hóa đơn đang xử lý. */
  forItem(currentItem: string, invoiceId?: string): RunStepReporter {
    return (l) => this.line({ currentItem, invoiceId, ...l });
  }
}
