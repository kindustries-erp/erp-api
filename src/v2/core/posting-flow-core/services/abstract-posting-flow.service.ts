import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  buildPosting,
  fingerprintSource,
  isBalanced,
} from '../engines/posting.engine';
import type {
  PostingApproveResult,
  PostingDefaults,
  PostingDraft,
  PostingJournalPort,
  PostingRule,
  PostingRulePort,
  PostingScope,
  PostingSource,
  PostingSourcePort,
  PostingSyncRange,
  PostingSyncResult,
} from '../contracts/posting-flow-core.contract';

export const MAX_SYNC_SOURCES = 500;

type SyncOutcome = 'created' | 'updated' | 'unchanged' | 'stale' | 'rejected';

const message = (error: unknown): string =>
  error instanceof Error ? error.message : 'Lỗi không xác định';

/**
 * Điều phối hạch toán. `sync` là cửa duy nhất đưa chứng từ lên nhật ký: chạy lại không nhân đôi,
 * nên nút bấm, sự kiện sau commit hay job định kỳ đều gọi được.
 * Mỗi chứng từ một transaction để một lỗi không hủy cả lô.
 */
export abstract class AbstractPostingFlowService {
  protected abstract readonly sources: PostingSourcePort[];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly rules: PostingRulePort,
    protected readonly journal: PostingJournalPort,
  ) {}

  async sync(
    scope: PostingScope,
    range: PostingSyncRange,
    actorId: string | null,
  ): Promise<PostingSyncResult> {
    if (range.dateFrom > range.dateTo) {
      throw new BadRequestException('Từ ngày phải trước đến ngày.');
    }
    const port = this.sourcePort(scope);
    const manager = this.dataSource.manager;
    const found = await port.find(manager, range, MAX_SYNC_SOURCES + 1);
    if (found.length > MAX_SYNC_SOURCES) {
      throw new BadRequestException(
        `Quá ${MAX_SYNC_SOURCES} chứng từ, hãy thu hẹp khoảng ngày.`,
      );
    }
    const rules = await this.rules.rules(manager, scope);
    const defaults = await this.rules.defaults(manager);
    const result: PostingSyncResult = {
      created: 0,
      updated: 0,
      unchanged: 0,
      stale: 0,
      skippedRejected: 0,
      missingRules: 0,
      errors: [],
    };
    for (const source of found) {
      try {
        const { outcome, draft } = await this.syncOne(
          source,
          rules,
          defaults,
          actorId,
        );
        result[outcome === 'rejected' ? 'skippedRejected' : outcome] += 1;
        const written = outcome === 'created' || outcome === 'updated';
        if (written && draft.warnings.includes('NO_RULE')) {
          result.missingRules += 1;
        }
      } catch (error) {
        result.errors.push({
          sourceId: source.sourceId,
          message: message(error),
        });
      }
    }
    return result;
  }

  /**
   * Dựng lại bút toán của chứng từ vừa đổi. Chỉ đụng chứng từ đã có bút toán chờ duyệt hoặc đã ghi sổ
   * (đã ghi sổ hay sửa tay chỉ đánh dấu lệch nguồn); không tạo mới, không dựng lại cái đã từ chối.
   */
  async refresh(
    scope: PostingScope,
    ids: string[],
    actorId: string | null,
  ): Promise<PostingSyncResult['errors']> {
    const port = this.sourcePort(scope);
    const manager = this.dataSource.manager;
    const rules = await this.rules.rules(manager, scope);
    const defaults = await this.rules.defaults(manager);
    const sourceType = scope === 'INVOICE' ? 'INVOICE' : 'BANK';
    const errors: PostingSyncResult['errors'] = [];
    for (const id of [...new Set(ids)]) {
      try {
        // Cổng dòng tiền nhận cả `BANK` lẫn `CASH` và trả đúng loại của dòng.
        const source = await port.load(manager, sourceType, id);
        if (!source) continue;
        await this.syncOne(source, rules, defaults, actorId, true);
      } catch (error) {
        errors.push({ sourceId: id, message: message(error) });
      }
    }
    return errors;
  }

  async approve(
    ids: string[],
    options: { acceptStale?: boolean },
    actorId: string | null,
  ): Promise<PostingApproveResult[]> {
    const defaults = await this.rules.defaults(this.dataSource.manager);
    const results: PostingApproveResult[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        results.push(
          await this.approveOne(id, !!options.acceptStale, actorId, defaults),
        );
      } catch (error) {
        results.push({ id, ok: false, message: message(error) });
      }
    }
    return results;
  }

  reject(
    id: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const entry = await this.journal.lockById(manager, id);
      if (entry.status !== 'PENDING') {
        throw new BadRequestException(
          'Chỉ từ chối được bút toán đang chờ duyệt.',
        );
      }
      await this.journal.reject(manager, id, actorId, reason);
    });
  }

  cancel(
    id: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const entry = await this.journal.lockById(manager, id);
      if (entry.status !== 'POSTED') {
        throw new BadRequestException('Chỉ hủy được bút toán đã ghi sổ.');
      }
      await this.journal.cancel(manager, id, actorId, reason);
    });
  }

  private sourcePort(scope: PostingScope): PostingSourcePort {
    const port = this.sources.find((p) => p.scope === scope);
    if (!port) throw new BadRequestException(`Chưa hỗ trợ nguồn ${scope}.`);
    return port;
  }

  private syncOne(
    source: PostingSource,
    rules: PostingRule[],
    defaults: PostingDefaults,
    actorId: string | null,
    onlyExisting = false,
  ): Promise<{ outcome: SyncOutcome; draft: PostingDraft }> {
    const draft: PostingDraft = {
      ...buildPosting(source, rules, defaults),
      fingerprint: fingerprintSource(source),
    };
    return this.dataSource.transaction(async (manager) => {
      const done = (outcome: SyncOutcome) => ({ outcome, draft });
      const latest = await this.journal.findLatest(
        manager,
        source.sourceType,
        source.sourceId,
      );
      const changed = !!latest && latest.fingerprint !== draft.fingerprint;
      const live = latest?.status === 'PENDING' || latest?.status === 'POSTED';
      if (onlyExisting && !live) return done('unchanged');
      if (!latest || latest.status === 'CANCELLED') {
        await this.journal.createPending(manager, source, draft, actorId);
        return done('created');
      }
      if (latest.status === 'REJECTED') {
        // Kế toán đã từ chối: chỉ dựng lại khi chứng từ thật sự đổi.
        if (!changed) return done('rejected');
        await this.journal.createPending(manager, source, draft, actorId);
        return done('created');
      }
      if (latest.status === 'POSTED' || latest.manuallyEdited) {
        if (latest.isStale !== changed) {
          await this.journal.setStale(manager, latest.id, changed);
        }
        return done(changed ? 'stale' : 'unchanged');
      }
      const replaced = await this.journal.replacePending(
        manager,
        latest.id,
        source,
        draft,
      );
      return done(replaced ? 'updated' : 'unchanged');
    });
  }

  private approveOne(
    id: string,
    acceptStale: boolean,
    actorId: string | null,
    defaults: PostingDefaults,
  ): Promise<PostingApproveResult> {
    // Trả kết quả thay vì ném lỗi để cờ "lệch nguồn" vẫn được lưu khi từ chối duyệt.
    return this.dataSource.transaction(async (manager) => {
      const refuse = (text: string) => ({ id, ok: false, message: text });
      const entry = await this.journal.lockById(manager, id);
      if (entry.status !== 'PENDING') {
        return refuse('Bút toán không ở trạng thái chờ duyệt.');
      }
      if (!isBalanced(entry.lines)) {
        return refuse('Bút toán chưa cân Nợ Có.');
      }
      if (
        entry.lines.some((l) => defaults.tempAccountIds.includes(l.accountId))
      ) {
        return refuse('Còn tài khoản tạm, hãy chọn tài khoản trước khi duyệt.');
      }
      if (entry.sourceId && entry.sourceType !== 'MANUAL') {
        const scope = entry.sourceType === 'INVOICE' ? 'INVOICE' : 'CASHFLOW';
        const source = await this.sourcePort(scope).load(
          manager,
          entry.sourceType,
          entry.sourceId,
        );
        if (!source) return refuse('Chứng từ nguồn không còn hiệu lực.');
        if (fingerprintSource(source) !== entry.fingerprint && !acceptStale) {
          await this.journal.setStale(manager, id, true);
          return refuse(
            'Chứng từ nguồn đã đổi, hãy đồng bộ lại hoặc xác nhận.',
          );
        }
      }
      const entryNo = await this.journal.approve(manager, id, actorId);
      return { id, ok: true, entryNo };
    });
  }
}
