import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowResult,
  NO_FLOW_EVENTS,
} from '@/v2/core/flows/base';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';

import type { AdjustmentMatchPairDto } from '../dto/invoice-adjustment-match.dto';
import {
  checkMatches,
  matchBalances,
  negativeOriginals,
  overpaidWarnings,
} from '../helpers/invoice-adjustment-match.rules';
import {
  CANCEL_MATCH_SQL,
  FIND_MATCH_SQL,
  INSERT_MATCHES_SQL,
  LOCK_MATCH_INVOICES_SQL,
  MATCH_INVOICES_SQL,
  type MatchInvoiceRow,
  RELEASE_INACTIVE_MATCHES_SQL,
} from '../helpers/invoice-adjustment-match.sql';

interface MatchRow {
  id: string;
  original_invoice_id: string;
  adjusting_invoice_id: string;
}

export interface AdjustmentMatch {
  matchId: string;
  originalInvoiceId: string;
  adjustingInvoiceId: string;
}

const toMatch = (row: MatchRow): AdjustmentMatch => ({
  matchId: row.id,
  originalInvoiceId: row.original_invoice_id,
  adjustingInvoiceId: row.adjusting_invoice_id,
});

const unique = (ids: string[]): string[] => [...new Set(ids)].sort();

/**
 * Ghép và bỏ ghép hóa đơn điều chỉnh vào hóa đơn gốc. Cả lô hoặc không gì cả; khóa hóa đơn theo thứ tự id
 * như cấn trừ rồi mới đọc số, nên hai lệnh đồng thời không làm vượt giá trị. Không đổi trạng thái thuế và
 * không chạm khoản cấn trừ: tiền trên hóa đơn điều chỉnh tự tính cho hóa đơn gốc khi đọc.
 */
@Injectable()
export class InvoiceAdjustmentMatchFlowService extends AbstractFlow<never> {
  protected readonly events = NO_FLOW_EVENTS;

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly idempotency: FlowIdempotencyStore,
  ) {
    super();
  }

  match(
    pairs: AdjustmentMatchPairDto[],
    meta: FlowCommandMeta,
  ): Promise<FlowResult<{ matches: AdjustmentMatch[] }>> {
    const command = {
      operation: 'invoices.match-adjustments',
      meta,
      payload: { pairs },
    };
    return this.run(command, async ({ manager, issues }) => {
      const ids = unique(
        pairs.flatMap((p) => [p.adjustingInvoiceId, p.originalInvoiceId]),
      );
      const invoices = await this.lock(manager, ids);
      const missing = ids.filter((id) => !invoices.has(id));
      if (missing.length)
        throw new NotFoundException(
          `Không tìm thấy hóa đơn: ${missing.join(', ')}`,
        );
      issues.push(...checkMatches(pairs, invoices));
      if (issues.length) return { data: { matches: [] } };

      await manager.query(RELEASE_INACTIVE_MATCHES_SQL, [
        pairs.map((p) => p.adjustingInvoiceId),
        meta.actorId,
      ]);
      const rows: MatchRow[] = await manager.query(INSERT_MATCHES_SQL, [
        pairs.map((p) => p.originalInvoiceId),
        pairs.map((p) => p.adjustingInvoiceId),
        pairs.map((p) => p.basis ?? 'MANUAL'),
        meta.actorId,
        meta.note,
      ]);
      const originals = await this.read(
        manager,
        unique(pairs.map((p) => p.originalInvoiceId)),
      );
      issues.push(...overpaidWarnings(originals));
      return {
        data: { matches: rows.map(toMatch) },
        balances: matchBalances(originals),
      };
    });
  }

  /** Bỏ một lần ghép: giữ dòng cũ kèm người, thời điểm và lý do. */
  cancel(
    matchId: string,
    reason: string,
    meta: FlowCommandMeta,
  ): Promise<FlowResult<{ cancelled: AdjustmentMatch }>> {
    const command = {
      operation: 'invoices.cancel-adjustment-match',
      meta,
      payload: { matchId, reason },
    };
    return this.run(command, async ({ manager, issues }) => {
      const notFound = new NotFoundException(
        'Lần ghép này không còn hiệu lực, hãy tải lại',
      );
      const [match]: MatchRow[] = await manager.query(FIND_MATCH_SQL, [
        matchId,
      ]);
      if (!match) throw notFound;
      const ids = unique([
        match.original_invoice_id,
        match.adjusting_invoice_id,
      ]);
      await this.lock(manager, ids);
      // Driver trả [dòng, số dòng] cho UPDATE ... RETURNING.
      const [cancelled]: [unknown[], number] = await manager.query(
        CANCEL_MATCH_SQL,
        [matchId, meta.actorId, reason],
      );
      if (!cancelled.length) throw notFound;
      const after = await this.read(manager, ids);
      issues.push(...negativeOriginals(after), ...overpaidWarnings(after));
      return {
        data: { cancelled: toMatch(match) },
        balances: matchBalances(after),
      };
    });
  }

  private async lock(
    manager: EntityManager,
    ids: string[],
  ): Promise<Map<string, MatchInvoiceRow>> {
    await manager.query(LOCK_MATCH_INVOICES_SQL, [ids]);
    const rows = await this.read(manager, ids);
    return new Map(rows.map((row) => [row.id, row]));
  }

  private read(
    manager: EntityManager,
    ids: string[],
  ): Promise<MatchInvoiceRow[]> {
    return manager.query(MATCH_INVOICES_SQL, [ids]);
  }
}
