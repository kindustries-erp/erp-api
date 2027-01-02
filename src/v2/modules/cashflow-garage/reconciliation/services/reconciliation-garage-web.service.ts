import { randomUUID } from 'node:crypto';

import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  AbstractReconciliationWebSessionService,
  type ReconciliationWebData,
} from '@/v2/core/engines/reconciliation';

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
import { ReconciliationGarageCollectService } from './reconciliation-garage-collect.service';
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

/**
 * Phiên đối soát garage trên web. Mở, lưu nháp, chủ phiên và chống đè nằm ở `AbstractReconciliationWebSessionService`;
 * ở đây là phạm vi theo kỳ hoặc theo phiếu, số liệu sáu sheet và cách đặt nháp vào số liệu mới.
 */
@Injectable()
export class ReconciliationGarageWebService extends AbstractReconciliationWebSessionService<
  WebDraftRow,
  ReconciliationBatchGarage,
  ReconciliationGarageScope,
  WebSessionSnapshot,
  WebSessionView
> {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    batches: Repository<ReconciliationBatchGarage>,
    private readonly collector: ReconciliationGarageCollectService,
    private readonly previewer: ReconciliationGaragePreviewService,
    private readonly sources: ReconciliationGarageSourcesService,
  ) {
    super(batches, ReconciliationBatchGarage);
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

  /** Kiểm nháp đã lưu và tạo lô chờ. */
  async preview(id: string, version: number, userId: string | null) {
    const session = await this.ownAt(id, version, this.actor(userId));
    const { work } = session.snapshot as unknown as WebSessionSnapshot;
    const { rows, draftKeys } = draftToWorkRows(work, session.draft ?? []);
    if (!rows.length) throw new BadRequestException('Chưa điền ô nào');
    return this.previewer.preview({
      exported: session,
      workRows: rows,
      draftKeys,
      userId,
    });
  }

  /** Người dùng mất quyền xem hóa đơn hoặc sao kê sau lúc mở, hoặc phiên mở từ lúc chứng từ còn lấy theo kỳ. */
  protected async mustReload(
    session: ReconciliationBatchGarage,
    actorId: string,
  ): Promise<boolean> {
    const { work, web } = session.snapshot as unknown as WebSessionSnapshot;
    const now = await this.sources.access(actorId);
    const lost = (['invoices', 'bank', 'cash'] as const).some(
      (k) => work.access[k] && !now[k],
    );
    return lost || !web.documents;
  }

  protected async collect(
    scope: ReconciliationGarageScope,
    actorId: string,
  ): Promise<
    ReconciliationWebData<WebSessionSnapshot, ReconciliationBatchGarage>
  > {
    const { cases, snapshot, work } = await this.collector.collect(
      scope,
      actorId,
      RECONCILIATION_GARAGE_WEB_MAX_CASES,
    );
    return {
      columns: {
        branchId: null,
        dateFrom: scope.dateFrom,
        dateTo: scope.dateTo,
        caseIds: cases.map((c) => c.id),
      },
      snapshot: {
        ...snapshot,
        web: {
          at: new Date().toISOString(),
          documents: work.documents,
          sheets: toWebSheets(buildWorkLines(work)),
        },
      },
    };
  }

  protected hasFills(row: WebDraftRow): boolean {
    return hasFills(row);
  }

  protected compact(rows: WebDraftRow[]): WebDraftRow[] {
    return compactDraft(rows);
  }

  protected rebase(snapshot: WebSessionSnapshot, draft: WebDraftRow[]) {
    return rebaseDraft(snapshot.work, draft, randomUUID);
  }

  protected toView(
    session: ReconciliationBatchGarage,
    moved?: string[],
  ): WebSessionView {
    return toWebSessionView(session, moved);
  }

  protected scopeOf(
    session: ReconciliationBatchGarage,
  ): ReconciliationGarageScope {
    const byPeriod = !!session.dateFrom && !!session.dateTo;
    return {
      dateFrom: session.dateFrom,
      dateTo: session.dateTo,
      caseIds: byPeriod ? null : session.caseIds,
    };
  }

  protected scopeKey(scope: ReconciliationGarageScope): string {
    return scope.caseIds
      ? [...scope.caseIds].sort().join(',')
      : `${scope.dateFrom}..${scope.dateTo}`;
  }

  protected find(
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
}
