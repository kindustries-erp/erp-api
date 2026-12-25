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
  touchesSplitAccount,
} from '../engines/posting.engine';
import { strongerOutcome, type SyncOutcome } from '../engines/posting-outcome';
import {
  entryRefusal,
  PAIR_POSTED_MESSAGE,
  type PostingRefusal,
} from '../engines/posting-approval';
import {
  POSTING_LOAD_SOURCE_TYPE,
  POSTING_SCOPE_OF_SOURCE,
} from '../contracts/posting-flow-core.contract';
import type {
  JournalStatus,
  PostingApproveResult,
  PostingDefaults,
  PostingDraft,
  PostingEntryRecord,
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

type Context = FlowContext<never>;

const entryRef = (id: string): DocumentRef => ({
  type: 'JOURNAL_ENTRY',
  id,
  code: null,
});

const fail = (code: PostingIssueCode, message: string, ref?: DocumentRef) =>
  new FlowRejectedException([issue(code, message, { ref })]);

/**
 * Điều phối hạch toán. `sync` là cửa duy nhất đưa chứng từ lên nhật ký, chạy lại không nhân đôi.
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

  /** Duyệt theo cặp: chọn một bút toán thì bút toán chờ duyệt ở sổ còn lại của chứng từ được duyệt cùng. */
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
        const handled = new Set<string>();
        for (const id of ids) {
          if (handled.has(id)) continue;
          let members = [id];
          const approved = await this.step(
            context,
            entryRef(id),
            async (tx) => {
              const pair = await this.journal.findPair(tx, id);
              const pending = pair.filter((e) => e.status === 'PENDING');
              const targets =
                pair[0].status === 'PENDING' ? pending : [pair[0]];
              members = targets.map((e) => e.id);
              return this.approvePair(
                { ...context, manager: tx },
                targets,
                acceptStale,
                meta.actorId,
                defaults,
              );
            },
          );
          for (const member of members) {
            handled.add(member);
            const entryNo = approved?.get(member) ?? null;
            data.push({ id: member, ok: !!entryNo, entryNo });
          }
        }
        return { data };
      },
    );
  }

  /** Từ chối bút toán chờ duyệt và bút toán cặp đang chờ; lý do lấy từ `meta.note`. */
  reject(
    id: string,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<PostingStatusResult>> {
    return this.changeStatus('posting.reject', id, meta, {
      from: 'PENDING',
      to: 'REJECTED',
      refusal: ['NOT_PENDING', 'Chỉ từ chối được bút toán đang chờ duyệt.'],
      write: (manager, entryId) =>
        this.journal.reject(manager, entryId, meta.actorId, meta.note),
    });
  }

  /** Hủy bút toán đã ghi sổ và bút toán cặp đã ghi sổ; lý do lấy từ `meta.note`. */
  cancel(
    id: string,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<PostingStatusResult>> {
    return this.changeStatus('posting.cancel', id, meta, {
      from: 'POSTED',
      to: 'CANCELLED',
      refusal: ['NOT_POSTED', 'Chỉ hủy được bút toán đã ghi sổ.'],
      write: (manager, entryId) =>
        this.journal.cancel(manager, entryId, meta.actorId, meta.note),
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
      write: (manager: EntityManager, entryId: string) => Promise<void>;
    },
  ): Promise<FlowResult<PostingStatusResult>> {
    return this.run({ operation, meta, payload: { id } }, async (context) => {
      const pair = await this.journal.findPair(context.manager, id);
      const [entry] = pair;
      if (entry.status !== change.from) {
        const [code, message] = change.refusal;
        context.issues.push(issue(code, message, { ref: entryRef(id) }));
        return { data: { id, status: entry.status } };
      }
      const pairPosted = pair.some((e) => e.status === 'POSTED');
      if (change.to === 'REJECTED' && pairPosted) {
        throw fail('PAIR_POSTED', PAIR_POSTED_MESSAGE, entryRef(id));
      }
      for (const member of pair) {
        if (member.status === change.from) {
          await change.write(context.manager, member.id);
        }
      }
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

  /**
   * Duyệt các bút toán của một chứng từ: kiểm hết trước, một cái không đạt thì không cái nào ghi sổ.
   * Trả số chứng từ theo id; rỗng khi không duyệt được (lý do vào `issues`, cờ lệch nguồn vẫn được lưu).
   */
  private async approvePair(
    { manager, issues }: Context,
    entries: PostingEntryRecord[],
    acceptStale: boolean,
    actorId: string | null,
    defaults: PostingDefaults,
  ): Promise<Map<string, string>> {
    const numbers = new Map<string, string>();
    let refused = false;
    for (const entry of entries) {
      const refusal =
        entryRefusal(entry, defaults) ??
        (await this.sourceRefusal(manager, entry, acceptStale));
      if (!refusal) continue;
      refused = true;
      issues.push(
        issue(refusal[0], refusal[1], {
          severity: 'warning',
          ref: entryRef(entry.id),
        }),
      );
    }
    if (refused) return numbers;
    for (const { id } of entries) {
      numbers.set(id, await this.journal.approve(manager, id, actorId));
    }
    return numbers;
  }

  private async sourceRefusal(
    manager: EntityManager,
    entry: PostingEntryRecord,
    acceptStale: boolean,
  ): Promise<PostingRefusal | null> {
    const scope = POSTING_SCOPE_OF_SOURCE[entry.sourceType];
    if (!entry.sourceId || !scope) return null;
    const source = await this.sourcePort(scope).load(
      manager,
      entry.sourceType,
      entry.sourceId,
    );
    if (!source) {
      return ['SOURCE_INACTIVE', 'Chứng từ nguồn không còn hiệu lực.'];
    }
    const sourceChanged =
      fingerprintSource(source) !== entry.fingerprint &&
      fingerprintSource(source, true) !== entry.fingerprint;
    if (!sourceChanged || acceptStale) return null;
    await this.journal.setStale(manager, entry.id, true);
    return [
      'SOURCE_CHANGED',
      'Chứng từ nguồn đã đổi, hãy đồng bộ lại hoặc xác nhận.',
    ];
  }
}
