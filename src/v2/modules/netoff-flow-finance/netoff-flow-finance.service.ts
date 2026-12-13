import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { NetoffCommand } from '@/v2/core/netoff-flow-core';
import { ErpAction } from '@/v2/core/rbac-core';

import { CASHFLOW_SOURCE_TYPE } from './adapters/cashflow-netoff-source.adapter';
import { NetoffLedgerAdapter } from './adapters/netoff-ledger.adapter';
import type {
  NetoffCommandDto,
  QueryNetoffSuggestionsDto,
} from './dto/netoff.dto';
import { toNetoffOutcomeResponse } from './helpers/netoff-flow.mapper';
import {
  NetoffAccessService,
  type NetoffCaller,
} from './services/netoff-access.service';
import { NetoffFlowCommandService } from './services/netoff-flow-command.service';
import { NetoffFlowQueryService } from './services/netoff-flow-query.service';
import { NetoffPartnerService } from './services/netoff-partner.service';

export type { NetoffCaller };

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
  ) {}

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
