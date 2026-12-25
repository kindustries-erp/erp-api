import { HttpException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

import {
  AbstractFlow,
  type DocumentRef,
  type FlowCommandMeta,
  type FlowContext,
  FlowRejectedException,
  type FlowResult,
  issue,
  NO_FLOW_EVENTS,
} from '@/v2/core/flows/base';
import type { FlowIdempotencyPort } from '@/v2/core/platform/flow-idempotency';
import {
  buildPosting,
  fingerprintSource,
  touchesParentAccount,
  touchesSplitAccount,
  isBalanced,
} from '../engines/posting.engine';
import {
  POSTING_LOAD_SOURCE_TYPE,
  POSTING_SCOPE_OF_SOURCE,
} from '../contracts/posting-flow-core.contract';
import type {
  JournalStatus,
  PostingApproveResult,
  PostingDefaults,
  PostingDraft,
  PostingIssueCode,
  PostingJournalPort,
  PostingRule,
  PostingRulePort,
  PostingScope,
  PostingSource,
  PostingSourcePort,
  PostingStatusResult,
  PostingSyncRange,
  PostingSyncResult,
} from '../contracts/posting-flow-core.contract';

export const MAX_SYNC_SOURCES = 500;

type SyncOutcome = 'created' | 'updated' | 'unchanged' | 'stale' | 'rejected';

/** Kết quả chung của một chứng từ có nhiều sổ: lấy kết quả đáng chú ý nhất. */
const OUTCOME_RANK: SyncOutcome[] = [
  'unchanged',
  'rejected',
  'stale',
  'updated',
  'created',
];
const strongerOutcome = (a: SyncOutcome, b: SyncOutcome): SyncOutcome =>
  OUTCOME_RANK.indexOf(b) > OUTCOME_RANK.indexOf(a) ? b : a;
type Context = FlowContext<never>;

const entryRef = (id: string): DocumentRef => ({
  type: 'JOURNAL_ENTRY',
  id,
  code: null,
});

const fail = (code: PostingIssueCode, message: string, ref?: DocumentRef) =>
  new FlowRejectedException([issue(code, message, { ref })]);

/**
 * Điều phối hạch toán. `sync` là cửa duy nhất đưa chứng từ lên nhật ký: chạy lại không nhân đôi,
 * nên nút bấm, sự kiện sau commit hay job định kỳ đều gọi được.
 * Lệnh cả lô chạy trong một transaction, mỗi chứng từ một savepoint: chứng từ lỗi bị bỏ qua và
 * báo bằng `issues` mức `warning`, các chứng từ khác vẫn được ghi.
 */
export abstract class AbstractPostingFlowService extends AbstractFlow<never> {
  protected readonly events = NO_FLOW_EVENTS;
  protected abstract readonly sources: PostingSourcePort[];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly idempotency: FlowIdempotencyPort,
    protected readonly rules: PostingRulePort,
    protected readonly journal: PostingJournalPort,
  ) {
    super();
  }

  sync(
    scope: PostingScope,
    range: PostingSyncRange,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<PostingSyncResult>> {
    const payload = { scope, ...range };
    return this.run(
      { operation: 'posting.sync', meta, payload },
      async (context) => {
        if (range.dateFrom > range.dateTo) {
          throw fail('INVALID_RANGE', 'Từ ngày phải trước đến ngày.');
        }
        const { manager } = context;
        const port = this.sourcePort(scope);
        const found = await port.find(manager, range, MAX_SYNC_SOURCES + 1);
        if (found.length > MAX_SYNC_SOURCES) {
          throw fail(
            'TOO_MANY_SOURCES',
            `Quá ${MAX_SYNC_SOURCES} chứng từ, hãy thu hẹp khoảng ngày.`,
          );
        }
        const rules = await this.rules.rules(manager, scope);
        const defaults = await this.rules.defaults(manager);
        const data: PostingSyncResult = {
          created: 0,
          updated: 0,
          unchanged: 0,
          stale: 0,
          skippedRejected: 0,
          missingRules: 0,
        };
        for (const source of found) {
          const ref = {
            type: source.sourceType,
            id: source.sourceId,
            code: source.reference,
          };
          const done = await this.step(context, ref, (tx) =>
            this.syncOne(tx, source, rules, defaults, meta.actorId),
          );
          if (!done) continue;
          const { outcome, draft } = done;
          data[outcome === 'rejected' ? 'skippedRejected' : outcome] += 1;
          const written = outcome === 'created' || outcome === 'updated';
          if (written && draft.warnings.includes('NO_RULE')) {
            data.missingRules += 1;
          }
        }
        return { data };
      },
    );
  }

  /**
   * Dựng lại bút toán của chứng từ vừa đổi. Chỉ đụng chứng từ đã có bút toán chờ duyệt hoặc đã ghi sổ
   * (đã ghi sổ hay sửa tay chỉ đánh dấu lệch nguồn); không tạo mới, không dựng lại cái đã từ chối.
   */
  refresh(
    scope: PostingScope,
    ids: string[],
    actorId: string | null,
  ): Promise<FlowResult<null>> {
    const meta = { actorId, idempotencyKey: null, dryRun: false, note: null };
    return this.run(
      { operation: 'posting.refresh', meta, payload: { scope, ids } },
      async (context) => {
        const { manager } = context;
        const port = this.sourcePort(scope);
        const rules = await this.rules.rules(manager, scope);
        const defaults = await this.rules.defaults(manager);
        const type = POSTING_LOAD_SOURCE_TYPE[scope];
        for (const id of new Set(ids)) {
          await this.step(context, { type, id, code: null }, async (tx) => {
            // Cổng dòng tiền nhận cả `BANK` lẫn `CASH` và trả đúng loại của dòng.
            const source = await port.load(tx, type, id);
            if (!source) return;
            await this.syncOne(tx, source, rules, defaults, actorId, true);
          });
        }
        return { data: null };
      },
    );
  }

  approve(
    ids: string[],
    options: { acceptStale?: boolean },
    meta: FlowCommandMeta,
  ): Promise<FlowResult<PostingApproveResult[]>> {
    const acceptStale = !!options.acceptStale;
    const payload = { ids, acceptStale };
    return this.run(
      { operation: 'posting.approve', meta, payload },
      async (context) => {
        const defaults = await this.rules.defaults(context.manager);
        const data: PostingApproveResult[] = [];
        for (const id of new Set(ids)) {
          const entryNo = await this.step(context, entryRef(id), (tx) =>
            this.approveOne(
              { ...context, manager: tx },
              id,
              acceptStale,
              meta.actorId,
              defaults,
            ),
          );
          data.push({ id, ok: !!entryNo, entryNo: entryNo ?? null });
        }
        return { data };
      },
    );
  }

  /** Từ chối bút toán chờ duyệt; lý do lấy từ `meta.note`. */
  reject(
    id: string,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<PostingStatusResult>> {
    return this.changeStatus('posting.reject', id, meta, {
      from: 'PENDING',
      to: 'REJECTED',
      refusal: ['NOT_PENDING', 'Chỉ từ chối được bút toán đang chờ duyệt.'],
      write: (manager) =>
        this.journal.reject(manager, id, meta.actorId, meta.note),
    });
  }

  /** Hủy bút toán đã ghi sổ; lý do lấy từ `meta.note`. */
  cancel(
    id: string,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<PostingStatusResult>> {
    return this.changeStatus('posting.cancel', id, meta, {
      from: 'POSTED',
      to: 'CANCELLED',
      refusal: ['NOT_POSTED', 'Chỉ hủy được bút toán đã ghi sổ.'],
      write: (manager) =>
        this.journal.cancel(manager, id, meta.actorId, meta.note),
    });
  }

  private changeStatus(
    operation: string,
    id: string,
    meta: FlowCommandMeta,
    change: {
      from: JournalStatus;
      to: JournalStatus;
      refusal: [PostingIssueCode, string];
      write: (manager: EntityManager) => Promise<void>;
    },
  ): Promise<FlowResult<PostingStatusResult>> {
    return this.run({ operation, meta, payload: { id } }, async (context) => {
      const entry = await this.journal.lockById(context.manager, id);
      if (entry.status !== change.from) {
        const [code, message] = change.refusal;
        context.issues.push(issue(code, message, { ref: entryRef(id) }));
        return { data: { id, status: entry.status } };
      }
      await change.write(context.manager);
      return { data: { id, status: change.to } };
    });
  }

  private sourcePort(scope: PostingScope): PostingSourcePort {
    const port = this.sources.find((p) => p.scope === scope);
    if (!port) {
      throw fail('UNSUPPORTED_SCOPE', `Chưa hỗ trợ nguồn ${scope}.`);
    }
    return port;
  }

  /**
   * Xử lý một chứng từ trong savepoint riêng. Lỗi thì chỉ bỏ phần của chứng từ đó, thêm cảnh báo
   * và trả null. Lỗi hệ thống ghi vào log, không đưa chi tiết ra ngoài.
   */
  private async step<T>(
    context: Context,
    ref: DocumentRef,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T | null> {
    try {
      return await context.manager.transaction(work);
    } catch (error) {
      const known = error instanceof HttpException;
      if (!known) {
        this.logger.error(
          `Lỗi hạch toán ${ref.type} ${ref.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      context.issues.push(
        issue(
          'ITEM_FAILED',
          known ? error.message : 'Lỗi hệ thống, vui lòng thử lại.',
          { severity: 'warning', ref },
        ),
      );
      return null;
    }
  }

  private async syncOne(
    manager: EntityManager,
    source: PostingSource,
    rules: PostingRule[],
    defaults: PostingDefaults,
    actorId: string | null,
    onlyExisting = false,
  ): Promise<{ outcome: SyncOutcome; draft: PostingDraft }> {
    const built = buildPosting(source, rules, defaults);
    const plain = fingerprintSource(source);
    const dimensional = fingerprintSource(source, true);
    const draft: PostingDraft = {
      ...built,
      fingerprint: touchesSplitAccount(built.lines, defaults)
        ? dimensional
        : plain,
    };
    const done = (outcome: SyncOutcome) => ({ outcome, draft });
    const parts = this.journal.partition(
      source,
      draft,
      defaults.bookTransferId ?? null,
    );
    const wanted = new Set<number | null>(
      parts.map((p) => p.invoiceFlag ?? null),
    );
    const live = await this.journal.findLive(
      manager,
      source.sourceType,
      source.sourceId,
    );
    // Chứng từ một sổ: bút toán cũ chưa ghi sổ (cờ null) chính là bút toán của sổ đó, không phải bút toán thừa.
    const adoptLegacy = parts.length === 1;
    const obsolete = live.filter(
      (e) =>
        !wanted.has(e.invoiceFlag) && !(adoptLegacy && e.invoiceFlag === null),
    );
    // Bút toán đã ghi sổ hoặc đã sửa tay ở sổ không còn ứng với nguồn: không dựng thêm để khỏi ghi trùng.
    const frozen = obsolete.filter(
      (e) => e.status === 'POSTED' || e.manuallyEdited,
    );
    if (frozen.length) {
      for (const entry of frozen) {
        if (!entry.isStale) {
          await this.journal.setStale(manager, entry.id, true);
        }
      }
      return done('stale');
    }
    // Chứng từ đã có bút toán sống thì làm đủ theo sổ (tạo sổ còn thiếu, bỏ sổ thừa) kể cả khi chỉ làm mới.
    const existingOnly = onlyExisting && live.length === 0;
    if (!existingOnly) {
      for (const entry of obsolete) {
        await this.journal.discard(manager, entry.id);
      }
    }
    let outcome: SyncOutcome = 'unchanged';
    for (const part of parts) {
      outcome = strongerOutcome(
        outcome,
        await this.syncPart(
          manager,
          source,
          part,
          actorId,
          existingOnly,
          [plain, dimensional],
          adoptLegacy,
        ),
      );
    }
    return done(outcome);
  }

  /** Đồng bộ bút toán của một sổ của chứng từ. */
  private async syncPart(
    manager: EntityManager,
    source: PostingSource,
    draft: PostingDraft,
    actorId: string | null,
    onlyExisting: boolean,
    fingerprints: string[],
    adoptLegacy: boolean,
  ): Promise<SyncOutcome> {
    const book = draft.invoiceFlag ?? null;
    const own = await this.journal.findLatest(
      manager,
      source.sourceType,
      source.sourceId,
      book,
    );
    // Bút toán cũ chưa ghi sổ: chứng từ một sổ thì dùng tiếp; chứng từ tách hai sổ thì chỉ giữ hiệu lực từ chối.
    const legacy =
      !own && book !== null
        ? await this.journal.findLatest(
            manager,
            source.sourceType,
            source.sourceId,
            null,
          )
        : null;
    const latest =
      own ??
      (legacy && (adoptLegacy || legacy.status === 'REJECTED') ? legacy : null);
    // Bật hoặc tắt tách tài khoản không làm chứng từ "đổi": chấp nhận cả hai dạng dấu vân tay.
    const changed =
      !!latest && !fingerprints.includes(latest.fingerprint ?? '');
    const live = latest?.status === 'PENDING' || latest?.status === 'POSTED';
    if (onlyExisting && !live) return 'unchanged';
    if (!latest || latest.status === 'CANCELLED') {
      await this.journal.createPending(manager, source, draft, actorId);
      return 'created';
    }
    if (latest.status === 'REJECTED') {
      // Kế toán đã từ chối: chỉ dựng lại khi chứng từ thật sự đổi.
      if (!changed) return 'rejected';
      await this.journal.createPending(manager, source, draft, actorId);
      return 'created';
    }
    if (latest.status === 'POSTED' || latest.manuallyEdited) {
      if (latest.isStale !== changed) {
        await this.journal.setStale(manager, latest.id, changed);
      }
      return changed ? 'stale' : 'unchanged';
    }
    const replaced = await this.journal.replacePending(
      manager,
      latest.id,
      source,
      draft,
    );
    return replaced ? 'updated' : 'unchanged';
  }

  /** Trả số chứng từ; không duyệt được thì thêm cảnh báo và trả null (cờ lệch nguồn vẫn được lưu). */
  private async approveOne(
    { manager, issues }: Context,
    id: string,
    acceptStale: boolean,
    actorId: string | null,
    defaults: PostingDefaults,
  ): Promise<string | null> {
    const refuse = (code: PostingIssueCode, message: string) => {
      issues.push(
        issue(code, message, { severity: 'warning', ref: entryRef(id) }),
      );
      return null;
    };
    const entry = await this.journal.lockById(manager, id);
    if (entry.status !== 'PENDING') {
      return refuse('NOT_PENDING', 'Bút toán không ở trạng thái chờ duyệt.');
    }
    if (!isBalanced(entry.lines)) {
      return refuse('UNBALANCED', 'Bút toán chưa cân Nợ Có.');
    }
    if (
      entry.lines.some((l) => defaults.tempAccountIds.includes(l.accountId))
    ) {
      return refuse(
        'TEMP_ACCOUNT',
        'Còn tài khoản tạm, hãy chọn tài khoản trước khi duyệt.',
      );
    }
    if (touchesSplitAccount(entry.lines, defaults)) {
      return refuse(
        'CHILD_ACCOUNT_MISSING',
        'Còn dòng ở tài khoản đã tách theo chi nhánh và hóa đơn, hãy bổ sung chi nhánh, lựa chọn hóa đơn hoặc sinh tài khoản con.',
      );
    }
    if (touchesParentAccount(entry.lines, defaults)) {
      return refuse(
        'PARENT_ACCOUNT',
        'Còn dòng ở tài khoản tổng hợp, hãy chọn tài khoản chi tiết trước khi duyệt.',
      );
    }
    const scope = POSTING_SCOPE_OF_SOURCE[entry.sourceType];
    if (entry.sourceId && scope) {
      const source = await this.sourcePort(scope).load(
        manager,
        entry.sourceType,
        entry.sourceId,
      );
      if (!source) {
        return refuse('SOURCE_INACTIVE', 'Chứng từ nguồn không còn hiệu lực.');
      }
      const sourceChanged =
        fingerprintSource(source) !== entry.fingerprint &&
        fingerprintSource(source, true) !== entry.fingerprint;
      if (sourceChanged && !acceptStale) {
        await this.journal.setStale(manager, id, true);
        return refuse(
          'SOURCE_CHANGED',
          'Chứng từ nguồn đã đổi, hãy đồng bộ lại hoặc xác nhận.',
        );
      }
    }
    return this.journal.approve(manager, id, actorId);
  }
}
