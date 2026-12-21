import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Subscription } from 'rxjs';
import { DataSource, EntityManager } from 'typeorm';

import type { EinvoiceSyncRunKind } from '../entities/einvoice-sync-run.types';
import {
  EinvoiceSyncProgress,
  type EinvoiceSyncProgressEvent,
} from './einvoice-sync-progress.service';

const RUNS = 'einvoice_sync_runs_finance';
const LINES = 'einvoice_sync_run_lines_finance';

/** Ghi gộp mỗi giây, hoặc ngay khi một lượt dồn đủ ngần này dòng hay vừa kết thúc. */
export const RUN_FLUSH_MS = 1000;
export const RUN_FLUSH_MAX_LINES = 200;
/** Lượt `running` không có dòng mới quá ngần này phút thì coi là treo. */
export const RUN_STALE_MINUTES = 5;
const SWEEP_MS = 60_000;
const LINE_INSERT_CHUNK = 200;
/** Số lượt đang chạy giữ trong bộ nhớ tối đa (lượt không bao giờ gửi `completed` bị đẩy ra dần). */
const MAX_ACTIVE_RUNS = 200;

/** Lượt cũ (không có `kind`) suy ra từ `type` của sự kiện. */
const KIND_BY_TYPE: Record<string, EinvoiceSyncRunKind> = {
  bulk: 'gdt-range',
  'xml-import': 'xml-import',
  'original-pdf': 'original-pdf',
};

const kindOf = (e: EinvoiceSyncProgressEvent): EinvoiceSyncRunKind =>
  (e.kind as EinvoiceSyncRunKind | undefined) ??
  KIND_BY_TYPE[e.type] ??
  'gdt-range';

type ActiveRun = { kind: EinvoiceSyncRunKind; direction: string | null };

type Buffered = {
  first: EinvoiceSyncProgressEvent;
  events: EinvoiceSyncProgressEvent[];
};

/**
 * Lưu mọi lượt đồng bộ có `runId` vào `einvoice_sync_runs_finance` và log từng dòng vào
 * `einvoice_sync_run_lines_finance`, để web nối lại terminal khi mở lại drawer hay tải lại trang.
 * Ghi gộp theo lô; lỗi ghi DB chỉ log, không làm hỏng lượt đồng bộ. Giả định API chạy một instance.
 */
@Injectable()
export class EinvoiceSyncRunRecorder
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EinvoiceSyncRunRecorder.name);
  private readonly buffer = new Map<string, Buffered>();
  /** Lượt đang chạy trong tiến trình này, kể cả lượt chưa kịp ghi DB (theo thứ tự bắt đầu). */
  private readonly active = new Map<string, ActiveRun>();
  private subscription?: Subscription;
  private flushTimer?: NodeJS.Timeout;
  private sweepTimer?: NodeJS.Timeout;
  private chain: Promise<void> = Promise.resolve();
  private readonly bootAt = new Date();

  constructor(
    private readonly dataSource: DataSource,
    private readonly progress: EinvoiceSyncProgress,
  ) {}

  onModuleInit(): void {
    this.subscription = this.progress.progress$.subscribe((e) =>
      this.record(e),
    );
    this.flushTimer = setInterval(() => void this.flush(), RUN_FLUSH_MS);
    this.sweepTimer = setInterval(() => void this.sweepStale(), SWEEP_MS);
    this.flushTimer.unref?.();
    this.sweepTimer.unref?.();
  }

  /** Lượt `running` của tiến trình trước (deploy, restart) không bao giờ kết thúc: đánh dấu `interrupted`. */
  async onApplicationBootstrap(): Promise<void> {
    await this.markInterrupted('"heartbeat_at" < $1', [this.bootAt]);
  }

  async onModuleDestroy(): Promise<void> {
    this.subscription?.unsubscribe();
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    await this.flush();
  }

  record(event: EinvoiceSyncProgressEvent): void {
    if (!event.runId || !event.seq) return;
    this.trackActive(event);
    const entry = this.buffer.get(event.runId);
    if (entry) entry.events.push(event);
    else this.buffer.set(event.runId, { first: event, events: [event] });
    const size = this.buffer.get(event.runId)!.events.length;
    if (event.completed || size >= RUN_FLUSH_MAX_LINES) void this.flush();
  }

  /**
   * Lượt đang chạy mới nhất khớp loại và chiều trong tiến trình này. Dùng cho 409 ngay ở giây đầu
   * của lượt, khi dòng của lượt còn nằm trong bộ đệm chưa ghi DB.
   */
  activeRunId(kinds: EinvoiceSyncRunKind[], direction: string): string | null {
    let found: string | null = null;
    for (const [runId, run] of this.active) {
      if (run.direction === direction && kinds.includes(run.kind))
        found = runId;
    }
    return found;
  }

  private trackActive(event: EinvoiceSyncProgressEvent): void {
    const runId = event.runId!;
    if (event.completed) {
      this.active.delete(runId);
      return;
    }
    if (this.active.has(runId)) return;
    this.active.set(runId, {
      kind: kindOf(event),
      direction: event.direction ?? null,
    });
    if (this.active.size > MAX_ACTIVE_RUNS)
      this.active.delete(this.active.keys().next().value!);
  }

  /** Ghi hết bộ đệm; các lần gọi xếp hàng nối tiếp để không ghi chồng. */
  flush(): Promise<void> {
    this.chain = this.chain.then(() => this.drain());
    return this.chain;
  }

  /**
   * Lượt `running` lâu không có dòng mới thì coi là treo. Bỏ qua lượt còn chạy trong tiến trình này:
   * một bước chậm (vd. tải PDF) có thể im hơn {@link RUN_STALE_MINUTES} phút mà lượt vẫn sống.
   */
  async sweepStale(): Promise<void> {
    await this.markInterrupted(
      `"heartbeat_at" < now() - interval '${RUN_STALE_MINUTES} minutes' AND NOT ("id"::text = ANY($1::text[]))`,
      [[...this.active.keys()]],
    );
  }

  private async drain(): Promise<void> {
    if (!this.buffer.size) return;
    const batches = [...this.buffer.entries()];
    this.buffer.clear();
    for (const [runId, entry] of batches) {
      try {
        await this.dataSource.transaction(async (m) => {
          await this.upsertRun(m, runId, entry);
          await this.insertLines(m, runId, entry.events);
        });
      } catch (err) {
        this.logger.error(
          `Không ghi được log lượt đồng bộ ${runId}: ${(err as Error).message}`,
        );
      }
    }
  }

  private async upsertRun(
    m: EntityManager,
    runId: string,
    { first, events }: Buffered,
  ): Promise<void> {
    const last = events.reduce((a, b) => ((b.seq ?? 0) > (a.seq ?? 0) ? b : a));
    const done = events.find((e) => e.completed);
    const status = done
      ? done.level === 'error'
        ? 'error'
        : 'done'
      : 'running';
    const at = (e: EinvoiceSyncProgressEvent) =>
      e.at ?? new Date().toISOString();
    await m.query(
      `INSERT INTO "${RUNS}" AS r ("id", "kind", "direction", "trigger", "status", "current", "total",
         "last_message", "current_item", "last_seq", "started_by", "started_at", "finished_at", "heartbeat_at")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT ("id") DO UPDATE SET
         "current" = EXCLUDED."current",
         "total" = EXCLUDED."total",
         "last_message" = EXCLUDED."last_message",
         "current_item" = COALESCE(EXCLUDED."current_item", r."current_item"),
         "last_seq" = GREATEST(r."last_seq", EXCLUDED."last_seq"),
         "heartbeat_at" = EXCLUDED."heartbeat_at",
         "status" = CASE
           WHEN EXCLUDED."status" <> 'running' THEN EXCLUDED."status"
           WHEN r."status" = 'interrupted' THEN 'running'
           ELSE r."status" END,
         "finished_at" = CASE
           WHEN EXCLUDED."status" = 'running' AND r."status" = 'interrupted' THEN NULL
           ELSE COALESCE(EXCLUDED."finished_at", r."finished_at") END,
         "updated_at" = now()`,
      [
        runId,
        kindOf(first),
        first.direction ?? null,
        first.trigger ?? 'manual',
        status,
        last.current ?? 0,
        last.total ?? 0,
        last.message ?? null,
        last.currentItem ?? null,
        last.seq ?? 0,
        first.startedBy ?? null,
        at(first),
        done ? at(done) : null,
        at(last),
      ],
    );
  }

  private async insertLines(
    m: EntityManager,
    runId: string,
    events: EinvoiceSyncProgressEvent[],
  ): Promise<void> {
    for (let i = 0; i < events.length; i += LINE_INSERT_CHUNK) {
      const chunk = events.slice(i, i + LINE_INSERT_CHUNK);
      const params: unknown[] = [];
      const rows = chunk.map((e) => {
        params.push(
          runId,
          e.seq,
          e.stage ?? 'session',
          e.level ?? 'info',
          e.message ?? '',
          e.currentItem ?? null,
          e.invoiceId ?? null,
          e.current ?? 0,
          e.total ?? 0,
          e.at ?? new Date().toISOString(),
        );
        const b = params.length - 10;
        return `(${Array.from({ length: 10 }, (_, k) => `$${b + k + 1}`).join(', ')})`;
      });
      await m.query(
        `INSERT INTO "${LINES}" ("run_id", "seq", "stage", "level", "message", "current_item",
           "invoice_id", "current", "total", "created_at")
         VALUES ${rows.join(', ')}
         ON CONFLICT ("run_id", "seq") DO NOTHING`,
        params,
      );
    }
  }

  private async markInterrupted(
    where: string,
    params: unknown[],
  ): Promise<void> {
    try {
      const res = await this.dataSource.query(
        `UPDATE "${RUNS}" SET "status" = 'interrupted', "finished_at" = now(), "updated_at" = now()
         WHERE "status" = 'running' AND ${where}`,
        params,
      );
      const count = Array.isArray(res) ? Number(res[1] ?? 0) : 0;
      if (count) this.logger.warn(`Đánh dấu ${count} lượt đồng bộ bị ngắt.`);
    } catch (err) {
      this.logger.error(
        `Không đánh dấu được lượt đồng bộ bị ngắt: ${(err as Error).message}`,
      );
    }
  }
}
