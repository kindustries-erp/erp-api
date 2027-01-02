import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  AbstractReconciliationWebSessionService,
  type ReconciliationWebData,
} from '@/v2/core/engines/reconciliation';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import {
  compactFinanceDraft,
  financeHasFills,
  rebaseFinanceDraft,
} from '../helpers/reconciliation-finance-web-draft.rules';
import { financeWebPurposes } from '../helpers/reconciliation-finance-web-options';
import { FINANCE_WEB_SESSIONS_SQL } from '../helpers/reconciliation-finance-web.sql';
import type {
  FinanceWebDraftRow,
  FinanceWebSnapshot,
  FinanceWebView,
} from '../helpers/reconciliation-finance-web.types';
import {
  type FinanceWebScope,
  ReconciliationFinanceWebDataService,
} from './reconciliation-finance-web-data.service';
import { ReconciliationFinanceWebPreviewService } from './reconciliation-finance-web-preview.service';

/** Một phiên còn việc dở, cho drawer mở trang đối soát. */
export interface FinanceWebSessionItem {
  id: string;
  sourceType: 'BANK' | 'CASH';
  dateFrom: string;
  dateTo: string;
  filled: number;
  savedAt: string;
}

/**
 * Phiên đối soát sao kê và hóa đơn trên web, mỗi phiên một nguồn, một kỳ, mọi chi nhánh (`branchId` luôn null). Quyền kiểm ở
 * `ReconciliationFinanceWebService`.
 */
@Injectable()
export class ReconciliationFinanceWebSessionService extends AbstractReconciliationWebSessionService<
  FinanceWebDraftRow,
  ReconciliationBatchFinance,
  FinanceWebScope,
  FinanceWebSnapshot,
  FinanceWebView
> {
  constructor(
    @InjectRepository(ReconciliationBatchFinance)
    batches: Repository<ReconciliationBatchFinance>,
    private readonly data: ReconciliationFinanceWebDataService,
    private readonly previewer: ReconciliationFinanceWebPreviewService,
  ) {
    super(batches, ReconciliationBatchFinance);
  }

  /** Các phiên của người dùng còn ô chưa ghi, mới sửa trước. */
  async list(
    userId: string | null,
    branchId: string | null,
    sources: string[],
  ): Promise<FinanceWebSessionItem[]> {
    const rows: (Omit<FinanceWebSessionItem, 'filled' | 'savedAt'> & {
      draft: FinanceWebDraftRow[];
      savedAt: Date;
    })[] = await this.batches.query(FINANCE_WEB_SESSIONS_SQL, [
      this.actor(userId),
      branchId,
      sources,
    ]);
    return rows.flatMap(({ draft, savedAt, ...row }) => {
      const filled = draft.filter(financeHasFills).length;
      return filled ? [{ ...row, filled, savedAt: savedAt.toISOString() }] : [];
    });
  }

  async preview(
    id: string,
    version: number,
    userId: string | null,
    visible: (ids: string[]) => Promise<Set<string>>,
  ) {
    const session = await this.ownAt(id, version, this.actor(userId));
    return this.previewer.preview(session, visible);
  }

  /** Phiên lưu trước khi hóa đơn có mục đích, ghi chú: đọc lại số liệu, nháp vẫn giữ. */
  protected mustReload(session: ReconciliationBatchFinance): Promise<boolean> {
    const { web } = session.snapshot as unknown as FinanceWebSnapshot;
    return Promise.resolve(web.invoices.some((i) => i.note === undefined));
  }

  protected async collect(
    scope: FinanceWebScope,
  ): Promise<
    ReconciliationWebData<FinanceWebSnapshot, ReconciliationBatchFinance>
  > {
    return {
      snapshot: { web: await this.data.collect(scope) },
      columns: { ...scope, accountId: null },
    };
  }

  protected hasFills(row: FinanceWebDraftRow): boolean {
    return financeHasFills(row);
  }

  protected compact(rows: FinanceWebDraftRow[]): FinanceWebDraftRow[] {
    return compactFinanceDraft(rows);
  }

  protected rebase(
    snapshot: FinanceWebSnapshot,
    draft: FinanceWebDraftRow[],
    old: FinanceWebSnapshot,
  ) {
    return rebaseFinanceDraft(snapshot.web, draft, old.web);
  }

  protected toView(
    session: ReconciliationBatchFinance,
    moved: string[] = [],
  ): FinanceWebView {
    const { web } = session.snapshot as unknown as FinanceWebSnapshot;
    return {
      ...web,
      id: session.id,
      version: session.draftVersion,
      sourceType: session.sourceType,
      dateFrom: session.dateFrom,
      dateTo: session.dateTo,
      purposes: financeWebPurposes(),
      draft: session.draft ?? [],
      moved,
    };
  }

  protected scopeOf(session: ReconciliationBatchFinance): FinanceWebScope {
    const { sourceType, dateFrom, dateTo, branchId } = session;
    return { sourceType, dateFrom, dateTo, branchId };
  }

  protected scopeKey(scope: FinanceWebScope): string {
    return [
      'finance',
      scope.sourceType,
      scope.branchId ?? '*',
      scope.dateFrom,
      scope.dateTo,
    ].join(':');
  }

  protected find(
    repo: Repository<ReconciliationBatchFinance>,
    scope: FinanceWebScope,
    actorId: string,
  ): Promise<ReconciliationBatchFinance | null> {
    return repo
      .createQueryBuilder('b')
      .where("b.kind = 'EXPORT' AND b.channel = 'WEB'")
      .andWhere('b.actorId = :actorId', { actorId })
      .andWhere('b.sourceType = :sourceType', { sourceType: scope.sourceType })
      .andWhere('b.branchId IS NOT DISTINCT FROM CAST(:branchId AS uuid)', {
        branchId: scope.branchId,
      })
      .andWhere('b.dateFrom = :from AND b.dateTo = :to', {
        from: scope.dateFrom,
        to: scope.dateTo,
      })
      .orderBy('b.createdAt', 'DESC')
      .getOne();
  }
}
