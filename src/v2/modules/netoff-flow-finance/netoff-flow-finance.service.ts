import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { NetoffCommand } from '@/v2/core/flows/netoff';
import { buildPagination } from '@/common/utils/paginated-result';
import { ErpAction } from '@/v2/core/platform/rbac';

import { CASHFLOW_SOURCE_TYPE } from './adapters/cashflow-netoff-source.adapter';
import { NetoffLedgerAdapter } from './adapters/netoff-ledger.adapter';
import type {
  NetoffCommandDto,
  QueryNetoffSuggestionsDto,
} from './dto/netoff.dto';
import type { NetoffTargetAllocationDto } from './dto/netoff-response.dto';
import {
  toNetoffOutcomeResponse,
  toNetoffSourceSuggestions,
} from './helpers/netoff-flow.mapper';
import {
  NetoffAccessService,
  type NetoffCaller,
} from './services/netoff-access.service';
import { NetoffFlowCommandService } from './services/netoff-flow-command.service';
import {
  DEFAULT_NETOFF_SUGGESTIONS,
  NetoffFlowQueryService,
} from './services/netoff-flow-query.service';
import { NetoffPartnerService } from './services/netoff-partner.service';
import { NetoffTargetQueryService } from './services/netoff-target-query.service';

export type { NetoffCaller };

const SOURCE_TYPES: Array<'BANK' | 'CASH'> = ['BANK', 'CASH'];

const toCommand = (dto: NetoffCommandDto): NetoffCommand => ({
  lines: dto.lines ?? [],
  reversalIds: dto.reversalIds ?? [],
});

/**
 * Facade cấn trừ: kiểm phạm vi chi nhánh, quyền theo nguồn thật (BANK/CASH) và quyền xem hóa đơn
 * trước khi gọi orchestrator.
 */
@Injectable()
export class NetoffFlowFinanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: NetoffFlowCommandService,
    private readonly query: NetoffFlowQueryService,
    private readonly ledger: NetoffLedgerAdapter,
    private readonly access: NetoffAccessService,
    private readonly partners: NetoffPartnerService,
    private readonly targets: NetoffTargetQueryService,
  ) {}

  /**
   * Phân bổ của một hóa đơn. Dòng tiền ngoài quyền hoặc ngoài chi nhánh không liệt kê,
   * chỉ cộng vào `hiddenAmount`.
   */
  async targetAllocations(caller: NetoffCaller, targetId: string) {
    const [readable, writable] = await Promise.all([
      this.access.allowedSources(caller),
      this.access
        .allowedSources(caller, ErpAction.UPDATE)
        .catch((): typeof SOURCE_TYPES => []),
    ]);
    const rows = await this.targets.allocations(targetId);
    const invoice = await this.targets.invoice(targetId);
    const vouchers = await this.access.visibleVouchers(caller, [
      ...new Set(rows.map((r) => r.source_id)),
    ]);
    const visible = new Set(vouchers.map((v) => v.id));
    let hiddenCents = 0;
    const items: NetoffTargetAllocationDto[] = [];
    for (const row of rows) {
      if (!visible.has(row.source_id) || !readable.includes(row.source_type)) {
        hiddenCents += Math.round(row.amount * 100);
        continue;
      }
      items.push({
        id: row.id,
        sourceId: row.source_id,
        sourceType: row.source_type,
        code: row.code,
        transDate: row.trans_date,
        description: row.description,
        amount: row.amount,
        origin: row.origin,
        canReverse: writable.includes(row.source_type),
        sourceRemaining: row.source_remaining,
      });
    }
    return {
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), items.length),
      extraData: {
        targetId,
        hiddenAmount: hiddenCents / 100,
        code: invoice.code,
        direction: invoice.direction,
        total: invoice.total,
        used: invoice.used,
        remaining: invoice.remaining,
        blockedReason: invoice.blockedReason,
      },
    };
  }

  /** Dòng tiền còn cấn được vào hóa đơn, chỉ nguồn người dùng được sửa. */
  async targetSuggestions(
    caller: NetoffCaller,
    targetId: string,
    query: QueryNetoffSuggestionsDto,
  ) {
    // Chặn người không được xem dòng tiền hoặc hóa đơn trước khi đọc số của hóa đơn.
    await this.access.allowedSources(caller);
    const sources = await this.access
      .allowedSources(caller, ErpAction.UPDATE)
      .catch((): typeof SOURCE_TYPES => []);
    const invoice = await this.targets.invoice(targetId);
    const rows = await this.targets.candidates(invoice, {
      sources,
      branchId: caller.branchId ?? null,
      search: query.search,
    });
    const limit = query.limit ?? DEFAULT_NETOFF_SUGGESTIONS;
    const items = toNetoffSourceSuggestions(invoice, rows, {
      searching: !!query.search?.trim(),
      limit,
    });
    return {
      items,
      pagination: buildPagination(1, limit, items.length),
      extraData: { targetId, remaining: invoice.remaining },
    };
  }

  async detail(caller: NetoffCaller, sourceId: string) {
    await this.access.assertVouchers(caller, [sourceId], ErpAction.READ);
    return this.query.detail(sourceId);
  }

  async suggestions(
    caller: NetoffCaller,
    sourceId: string,
    query: QueryNetoffSuggestionsDto,
  ) {
    const [voucher] = await this.access.assertVouchers(
      caller,
      [sourceId],
      ErpAction.READ,
    );
    return this.query.suggestions(voucher, query);
  }

  async partner(caller: NetoffCaller, sourceId: string) {
    const [voucher] = await this.access.assertVouchers(
      caller,
      [sourceId],
      ErpAction.READ,
    );
    return this.partners.overview(voucher);
  }

  async history(caller: NetoffCaller, sourceId: string) {
    await this.access.assertVouchers(caller, [sourceId], ErpAction.READ);
    return this.partners.history(sourceId);
  }

  async preview(caller: NetoffCaller, dto: NetoffCommandDto) {
    const command = toCommand(dto);
    await this.guardCommand(caller, command);
    return toNetoffOutcomeResponse(await this.flow.preview(command));
  }

  async allocate(
    caller: NetoffCaller,
    dto: NetoffCommandDto,
    idempotencyKey: string,
  ) {
    const command = toCommand(dto);
    await this.guardCommand(caller, command);
    return toNetoffOutcomeResponse(
      await this.flow.execute(command, {
        actorId: caller.userId || null,
        idempotencyKey,
        note: dto.note ?? null,
        reason: dto.note ?? null,
      }),
    );
  }

  async reverse(caller: NetoffCaller, allocationId: string, reason?: string) {
    const command = { lines: [], reversalIds: [allocationId] };
    await this.guardCommand(caller, command);
    return toNetoffOutcomeResponse(
      await this.flow.execute(command, {
        actorId: caller.userId || null,
        reason: reason ?? null,
      }),
    );
  }

  /** Nguồn của cả dòng thêm lẫn dòng đảo đều phải trong quyền của người gọi. */
  private async guardCommand(
    caller: NetoffCaller,
    command: NetoffCommand,
  ): Promise<void> {
    const reversed = await this.ledger.findByIds(
      this.dataSource.manager,
      command.reversalIds,
    );
    if (
      reversed.length !== new Set(command.reversalIds).size ||
      reversed.some((r) => r.sourceType !== CASHFLOW_SOURCE_TYPE)
    ) {
      throw new NotFoundException('Không tìm thấy phân bổ cần đảo');
    }
    const ids = [...command.lines, ...reversed].map((l) => l.sourceId);
    if (ids.length) {
      await this.access.assertVouchers(caller, ids, ErpAction.UPDATE);
    }
  }
}
