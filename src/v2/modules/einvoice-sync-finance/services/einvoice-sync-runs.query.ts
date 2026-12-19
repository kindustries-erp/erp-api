import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';

import type {
  EinvoiceSyncRunLineListResponseDto,
  EinvoiceSyncRunLineResponseDto,
  EinvoiceSyncRunListResponseDto,
  EinvoiceSyncRunResponseDto,
} from '../dto/einvoice-sync-run-response.dto';
import type {
  EinvoiceSyncRunLinesQueryDto,
  EinvoiceSyncRunsQueryDto,
} from '../dto/einvoice-sync-runs-query.dto';
import type { EinvoiceSyncRunKind } from '../entities/einvoice-sync-run.types';
import { EinvoiceSyncRunRecorder } from './einvoice-sync-run-recorder.service';

const RUN_COLUMNS = `r."id", r."kind", r."direction", r."trigger", r."status", r."current", r."total",
  r."last_message", r."current_item", r."last_seq", r."started_by", r."started_at", r."finished_at",
  r."heartbeat_at", COALESCE(u."full_name", u."email") AS "started_by_name"`;
const RUN_FROM = `FROM "einvoice_sync_runs_finance" r
  LEFT JOIN "users_management" u ON u."id" = r."started_by"`;

type RunRow = Record<string, unknown>;

const iso = (v: unknown): string | null =>
  v == null ? null : new Date(v as string).toISOString();

export function toRunDto(row: RunRow): EinvoiceSyncRunResponseDto {
  return {
    id: row.id as string,
    kind: row.kind as EinvoiceSyncRunResponseDto['kind'],
    direction: (row.direction as string | null) ?? null,
    trigger: row.trigger as EinvoiceSyncRunResponseDto['trigger'],
    status: row.status as EinvoiceSyncRunResponseDto['status'],
    current: Number(row.current ?? 0),
    total: Number(row.total ?? 0),
    lastMessage: (row.last_message as string | null) ?? null,
    currentItem: (row.current_item as string | null) ?? null,
    lastSeq: Number(row.last_seq ?? 0),
    startedBy: (row.started_by as string | null) ?? null,
    startedByName: (row.started_by_name as string | null) ?? null,
    startedAt: iso(row.started_at) as string,
    finishedAt: iso(row.finished_at),
    heartbeatAt: iso(row.heartbeat_at) as string,
  };
}

function toLineDto(row: RunRow): EinvoiceSyncRunLineResponseDto {
  return {
    seq: Number(row.seq),
    stage: row.stage as string,
    level: row.level as string,
    message: row.message as string,
    currentItem: (row.current_item as string | null) ?? null,
    invoiceId: (row.invoice_id as string | null) ?? null,
    current: Number(row.current ?? 0),
    total: Number(row.total ?? 0),
    createdAt: iso(row.created_at) as string,
  };
}

/** Đọc lượt đồng bộ và log từng dòng (chỉ đọc). */
@Injectable()
export class EinvoiceSyncRunsQuery {
  constructor(
    private readonly dataSource: DataSource,
    private readonly recorder: EinvoiceSyncRunRecorder,
  ) {}

  async list(
    query: EinvoiceSyncRunsQueryDto,
  ): Promise<EinvoiceSyncRunListResponseDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (col: string, value: unknown) => {
      if (value === undefined) return;
      params.push(value);
      where.push(`r."${col}" = $${params.length}`);
    };
    add('status', query.status);
    add('kind', query.kind);
    add('direction', query.direction);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [{ total }] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS "total" ${RUN_FROM} ${whereSql}`,
      params,
    );
    const rows: RunRow[] = await this.dataSource.query(
      `SELECT ${RUN_COLUMNS} ${RUN_FROM} ${whereSql}
       ORDER BY r."started_at" DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    return {
      items: rows.map(toRunDto),
      pagination: buildPagination(page, pageSize, Number(total)),
    };
  }

  async findOne(id: string): Promise<EinvoiceSyncRunResponseDto> {
    const rows: RunRow[] = await this.dataSource.query(
      `SELECT ${RUN_COLUMNS} ${RUN_FROM} WHERE r."id" = $1`,
      [id],
    );
    if (!rows.length)
      throw new NotFoundException('Không tìm thấy lượt đồng bộ');
    return toRunDto(rows[0]);
  }

  /** Log sau `afterSeq`, theo `seq` tăng dần. `pagination.total` là số dòng còn lại sau `afterSeq`. */
  async lines(
    id: string,
    query: EinvoiceSyncRunLinesQueryDto,
  ): Promise<EinvoiceSyncRunLineListResponseDto> {
    await this.findOne(id);
    const afterSeq = query.afterSeq ?? 0;
    const pageSize = query.pageSize ?? 1000;
    const [{ total }] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS "total" FROM "einvoice_sync_run_lines_finance"
       WHERE "run_id" = $1 AND "seq" > $2`,
      [id, afterSeq],
    );
    const rows: RunRow[] = await this.dataSource.query(
      `SELECT "seq", "stage", "level", "message", "current_item", "invoice_id", "current", "total", "created_at"
       FROM "einvoice_sync_run_lines_finance"
       WHERE "run_id" = $1 AND "seq" > $2
       ORDER BY "seq" ASC LIMIT $3`,
      [id, afterSeq, pageSize],
    );
    return {
      items: rows.map(toLineDto),
      pagination: buildPagination(1, pageSize, Number(total)),
    };
  }

  /** Lượt đang chạy mới nhất của các loại và chiều cho trước (để 409 trả kèm `runId`). */
  async findRunningId(
    kinds: EinvoiceSyncRunKind[],
    direction: string,
  ): Promise<string | null> {
    // Lượt mới bắt đầu có thể chưa kịp ghi DB (ghi gộp mỗi giây): hỏi bộ nhớ của recorder trước.
    const live = this.recorder.activeRunId(kinds, direction);
    if (live) return live;
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT "id" FROM "einvoice_sync_runs_finance"
       WHERE "status" = 'running' AND "kind" = ANY($1) AND "direction" = $2
       ORDER BY "started_at" DESC LIMIT 1`,
      [kinds, direction],
    );
    return rows[0]?.id ?? null;
  }
}
