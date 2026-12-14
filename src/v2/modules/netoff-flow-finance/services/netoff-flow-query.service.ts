import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';
import type { SuggestionVoucher } from '@/v2/core/cashflow-links-flow-core';
import { invoiceSearchTerms } from '@/v2/core/invoices-core/helpers/invoice-search.sql';

import {
  CASHFLOW_SOURCE_TYPE,
  CashflowNetoffSourceAdapter,
} from '../adapters/cashflow-netoff-source.adapter';
import { INVOICE_TARGET_TYPE } from '../adapters/invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from '../adapters/netoff-ledger.adapter';
import type { NetoffSourceDto } from '../dto/netoff-response.dto';
import {
  toNetoffAllocationDto,
  toNetoffSuggestions,
  type NetoffAllocationRow,
  type NetoffCandidateRow,
} from '../helpers/netoff-flow.mapper';
import {
  NETOFF_CANDIDATES_SQL,
  SOURCE_ALLOCATIONS_SQL,
  SOURCE_JOURNAL_SQL,
} from '../helpers/netoff-flow.sql';
import { NetoffFlowCommandService } from './netoff-flow-command.service';

export const DEFAULT_NETOFF_SUGGESTIONS = 20;

/** Đọc cấn trừ của một dòng tiền và hóa đơn gợi ý. Kéo dữ liệu V1 vào sổ trước khi đọc. */
@Injectable()
export class NetoffFlowQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: NetoffFlowCommandService,
    private readonly sources: CashflowNetoffSourceAdapter,
    private readonly ledger: NetoffLedgerAdapter,
  ) {}

  async detail(sourceId: string) {
    const legacySynced = await this.flow.refresh([sourceId]);
    const source = await this.source(sourceId);
    const rows = (await this.dataSource.query(SOURCE_ALLOCATIONS_SQL, [
      sourceId,
    ])) as NetoffAllocationRow[];
    const items = rows.map(toNetoffAllocationDto);
    return {
      source,
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), items.length),
      extraData: { legacySynced },
    };
  }

  async suggestions(
    voucher: SuggestionVoucher,
    query: { search?: string; limit?: number },
  ) {
    const terms = invoiceSearchTerms(query.search);
    const limit = query.limit ?? DEFAULT_NETOFF_SUGGESTIONS;
    const source = await this.source(voucher.id);
    const rows = (await this.dataSource.query(NETOFF_CANDIDATES_SQL, [
      voucher.direction,
      voucher.transDate,
      voucher.partnerId,
      source.remaining,
      voucher.id,
      voucher.description,
      terms.text,
      terms.amount,
    ])) as NetoffCandidateRow[];
    const items = toNetoffSuggestions(
      { ...voucher, amount: source.remaining },
      rows,
      { searching: !!terms.text, limit },
    );
    return {
      items,
      pagination: buildPagination(1, limit, items.length),
      extraData: { sourceId: voucher.id, remaining: source.remaining },
    };
  }

  /** Số dư cấn trừ hóa đơn của một dòng tiền. */
  async source(sourceId: string): Promise<NetoffSourceDto> {
    const [source] = await this.dataSource.transaction((manager) =>
      this.sources.lock(manager, [sourceId]),
    );
    if (!source) throw new NotFoundException('Không tìm thấy dòng tiền');
    const manager = this.dataSource.manager;
    const used =
      (
        await this.ledger.usedBySource(manager, CASHFLOW_SOURCE_TYPE, [
          sourceId,
        ])
      ).get(`${sourceId}|${INVOICE_TARGET_TYPE}`) ?? 0;
    const journal = (await this.dataSource.query(SOURCE_JOURNAL_SQL, [
      sourceId,
    ])) as unknown[];
    return {
      id: source.id,
      code: source.code,
      direction: source.direction,
      amount: source.amount,
      used,
      remaining:
        Math.max(0, Math.round(source.amount * 100) - Math.round(used * 100)) /
        100,
      blockedReason: source.blockedReason ?? null,
      journalPosted: journal.length > 0,
    };
  }
}
