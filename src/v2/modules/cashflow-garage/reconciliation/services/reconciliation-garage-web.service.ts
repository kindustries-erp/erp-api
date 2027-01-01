import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { RECONCILIATION_GARAGE_WEB_MAX_CASES } from '../helpers/reconciliation-garage-columns';
import {
  compactDraft,
  draftToWorkRows,
  hasFills,
  rebaseDraft,
  type WebDraftRow,
} from '../helpers/reconciliation-garage-web-draft.rules';
import {
  toWebSessionView,
  toWebSheets,
  type WebSessionSnapshot,
  type WebSessionView,
} from '../helpers/reconciliation-garage-web-view.helper';
import { WEB_SESSIONS_SQL } from '../helpers/reconciliation-garage.sql';
import { buildWorkLines } from '../helpers/reconciliation-garage-work-lines.helper';
import type { ReconciliationGarageScope } from './reconciliation-garage-data.service';
import { ReconciliationGarageExportService } from './reconciliation-garage-export.service';
import { ReconciliationGaragePreviewService } from './reconciliation-garage-preview.service';
import { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';

/** Một phiên còn việc dở, cho drawer mở trang đối soát. */
export interface WebSessionItem {
  id: string;
  dateFrom: string | null;
  dateTo: string | null;
  caseIds: string[];
  /** Mã phiếu khi phiên mở từ phiếu; phiên theo kỳ thì rỗng. */
  caseCodes: string[];
  filled: number;
  savedAt: string;
}

const DRAFT_CHANGED =
  'Bản nháp đã đổi ở cửa sổ khác. Tải lại trang để lấy bản mới nhất.';

/**
 * Phiên đối soát trên web: một lô EXPORT kênh WEB giữ số liệu lúc mở và các ô đang điền. Mỗi người một phiên cho một
 * phạm vi, chỉ chủ phiên mở được. Kiểm tra và ghi đi cùng đường với file Excel.
 */
@Injectable()
export class ReconciliationGarageWebService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    private readonly exporter: ReconciliationGarageExportService,
    private readonly previewer: ReconciliationGaragePreviewService,
    private readonly sources: ReconciliationGarageSourcesService,
  ) {}

  /** Mở phiên của phạm vi: còn ô đang điền thì trả nguyên phiên cũ, chưa điền hoặc chỉ có ghi chú riêng thì lấy số liệu mới. */
  async open(
    scope: ReconciliationGarageScope,
    userId: string | null,
  ): Promise<WebSessionView> {
    const actorId = this.actor(userId);
    const existing = await this.find(this.batches, scope, actorId);
    if (existing) {
      return existing.draft?.some(hasFills)
        ? this.view(existing, actorId)
        : this.reload(existing, actorId);
    }
    const data = await this.snapshot(scope, actorId);
    const session = await this.batches.manager.transaction(async (manager) => {
      const repo = manager.getRepository(ReconciliationBatchGarage);
      // Hai tab cùng mở một kỳ thì dùng chung một phiên.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `recon-web:${actorId}:${scopeKey(scope)}`,
      ]);
      return (
        (await this.find(repo, scope, actorId)) ??
        repo.save(
          repo.create({
            kind: 'EXPORT',
            channel: 'WEB',
            status: 'EXPORTED',
            parentId: null,
            branchId: null,
            dateFrom: scope.dateFrom,
            dateTo: scope.dateTo,
            caseIds: data.caseIds,
            snapshot: data.snapshot as never,
            changes: [],
            draft: [],
            draftVersion: 0,
            actorId,
          }),
        )
      );
    });
    return toWebSessionView(session);
  }

  /** Các phiên của chính người dùng còn ô chưa ghi, mới sửa trước. Không đọc `snapshot` vì nặng. */
  async list(userId: string | null): Promise<WebSessionItem[]> {
    const rows: (Omit<WebSessionItem, 'filled' | 'savedAt'> & {
      draft: WebDraftRow[];
      savedAt: Date;
    })[] = await this.batches.query(WEB_SESSIONS_SQL, [this.actor(userId)]);
    return rows.flatMap(({ draft, savedAt, ...row }) => {
      const filled = draft.filter(hasFills).length;
      return filled ? [{ ...row, filled, savedAt: savedAt.toISOString() }] : [];
    });
  }

  async get(id: string, userId: string | null): Promise<WebSessionView> {
    const actorId = this.actor(userId);
    return this.view(await this.own(id, actorId), actorId);
  }

  async saveDraft(
    id: string,
    input: { version: number; rows: WebDraftRow[] },
    userId: string | null,
  ): Promise<{ version: number; savedAt: string }> {
    const session = await this.own(id, this.actor(userId));
    if (new Set(input.rows.map((r) => r.id)).size !== input.rows.length) {
      throw new BadRequestException('Bản nháp có hai hàng trùng khóa');
    }
    await this.write(session, input.version, {
      draft: compactDraft(input.rows),
    });
    return { version: input.version + 1, savedAt: new Date().toISOString() };
  }

  /** Lấy số liệu mới, giữ các ô đã điền. */
  async refresh(
    id: string,
    version: number,
    userId: string | null,
  ): Promise<WebSessionView> {
    const actorId = this.actor(userId);
    const session = await this.own(id, actorId);
    if (session.draftVersion !== version) {
      throw new ConflictException(DRAFT_CHANGED);
    }
    return this.reload(session, actorId);
  }

  /** Kiểm nháp đã lưu và tạo lô chờ, kết quả giống nạp file Excel. */
  async preview(id: string, version: number, userId: string | null) {
    const session = await this.own(id, this.actor(userId));
    if (session.draftVersion !== version) {
      throw new ConflictException(DRAFT_CHANGED);
    }
    const { work } = session.snapshot as unknown as WebSessionSnapshot;
    const { rows, draftKeys } = draftToWorkRows(work, session.draft ?? []);
    if (!rows.length) throw new BadRequestException('Chưa điền ô nào');
    return this.previewer.preview({
      exported: session,
      parsed: {
        batchId: session.id,
        rows: [],
        invoiceRows: null,
        workRows: rows,
      },
      file: null,
      draftKeys,
      userId,
    });
  }

  /**
   * Lấy lại số liệu, giữ ô đã điền, khi người dùng mất quyền xem hóa đơn hoặc sao kê sau lúc mở, hoặc khi phiên mở từ
   * lúc chứng từ còn lấy theo kỳ.
   */
  private async view(
    session: ReconciliationBatchGarage,
    actorId: string,
  ): Promise<WebSessionView> {
    const { work, web } = session.snapshot as unknown as WebSessionSnapshot;
    const now = await this.sources.access(actorId);
    const lost = (['invoices', 'bank', 'cash'] as const).some(
      (k) => work.access[k] && !now[k],
    );
    return lost || !web.documents
      ? this.reload(session, actorId)
      : toWebSessionView(session);
  }

  private async reload(
    session: ReconciliationBatchGarage,
    actorId: string,
  ): Promise<WebSessionView> {
    const byPeriod = !!session.dateFrom && !!session.dateTo;
    const { snapshot, caseIds } = await this.snapshot(
      {
        dateFrom: session.dateFrom,
        dateTo: session.dateTo,
        caseIds: byPeriod ? null : session.caseIds,
      },
      actorId,
    );
    const { draft, moved } = rebaseDraft(
      snapshot.work,
      session.draft ?? [],
      randomUUID,
    );
    const patch = { snapshot: snapshot as never, caseIds, draft };
    await this.write(session, session.draftVersion, patch);
    return toWebSessionView(
      Object.assign(session, patch, { draftVersion: session.draftVersion + 1 }),
      moved,
    );
  }

  private async snapshot(scope: ReconciliationGarageScope, actorId: string) {
    const { cases, snapshot, work } = await this.exporter.collect(
      scope,
      actorId,
      RECONCILIATION_GARAGE_WEB_MAX_CASES,
      true,
    );
    const data: WebSessionSnapshot = {
      ...snapshot,
      web: {
        at: new Date().toISOString(),
        documents: work.documents,
        sheets: toWebSheets(buildWorkLines(work)),
      },
    };
    return { caseIds: cases.map((c) => c.id), snapshot: data };
  }

  /** Ghi khi chưa ai ghi sau bản `version`: điều kiện nằm trong câu UPDATE nên hai tab không đè nhau. */
  private async write(
    session: ReconciliationBatchGarage,
    version: number,
    patch: Partial<ReconciliationBatchGarage>,
  ): Promise<void> {
    const result = await this.batches.update(
      { id: session.id, draftVersion: version },
      { ...patch, draftVersion: version + 1 } as never,
    );
    if (!result.affected) throw new ConflictException(DRAFT_CHANGED);
  }

  private find(
    repo: Repository<ReconciliationBatchGarage>,
    scope: ReconciliationGarageScope,
    actorId: string,
  ): Promise<ReconciliationBatchGarage | null> {
    const qb = repo
      .createQueryBuilder('b')
      .where("b.kind = 'EXPORT' AND b.channel = 'WEB'")
      .andWhere('b.actorId = :actorId', { actorId });
    if (scope.caseIds) {
      qb.andWhere('b.dateFrom IS NULL')
        .andWhere('b.caseIds @> CAST(:ids AS jsonb)')
        .andWhere('b.caseIds <@ CAST(:ids AS jsonb)')
        .setParameter('ids', JSON.stringify(scope.caseIds));
    } else {
      qb.andWhere('b.dateFrom = :from AND b.dateTo = :to', {
        from: scope.dateFrom,
        to: scope.dateTo,
      });
    }
    return qb.orderBy('b.createdAt', 'DESC').getOne();
  }

  private async own(
    id: string,
    actorId: string,
  ): Promise<ReconciliationBatchGarage> {
    const session = await this.batches.findOne({
      where: { id, kind: 'EXPORT', channel: 'WEB' },
    });
    if (!session) throw new NotFoundException('Không tìm thấy phiên đối soát');
    if (session.actorId !== actorId) {
      throw new ForbiddenException('Phiên đối soát này của người khác');
    }
    return session;
  }

  private actor(userId: string | null): string {
    if (!userId) throw new ForbiddenException('Cần đăng nhập để đối soát');
    return userId;
  }
}

const scopeKey = (scope: ReconciliationGarageScope) =>
  scope.caseIds
    ? [...scope.caseIds].sort().join(',')
    : `${scope.dateFrom}..${scope.dateTo}`;
