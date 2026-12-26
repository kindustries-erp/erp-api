import { Injectable } from '@nestjs/common';

import type { PeriodCompareDto } from '@/common/dto/period-compare.dto';
import type { CashflowManagementCaller } from './cashflow-vouchers-management.facade';
import type {
  QueryCashflowPartnerDetailDto,
  QueryCashflowPartnersDto,
} from './dto/cashflow-overview.dto';
import {
  type CashflowFlowScope,
  CashflowOverviewService,
} from './services/cashflow-overview.service';
import { CashflowPartnerFlowService } from './services/cashflow-partner-flow.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';

/** Facade đọc số liệu tổng quan: luôn áp chi nhánh và nguồn BANK/CASH theo quyền của người gọi. */
@Injectable()
export class CashflowOverviewFacade {
  constructor(
    private readonly overviews: CashflowOverviewService,
    private readonly partnerFlows: CashflowPartnerFlowService,
    private readonly access: CashflowSourceAccessService,
  ) {}

  async overview(caller: CashflowManagementCaller, q: PeriodCompareDto) {
    return this.overviews.overview(q, await this.scope(caller));
  }

  async partners(
    caller: CashflowManagementCaller,
    q: QueryCashflowPartnersDto,
  ) {
    return this.partnerFlows.list(q, await this.scope(caller));
  }

  async partnerDetail(
    caller: CashflowManagementCaller,
    q: QueryCashflowPartnerDetailDto,
  ) {
    return this.partnerFlows.detail(q, await this.scope(caller));
  }

  private async scope(
    caller: CashflowManagementCaller,
  ): Promise<CashflowFlowScope> {
    const sourceType = await this.access.resolveSourceType(caller.userId);
    return {
      branchId: caller.branchId ?? null,
      sourceType: sourceType ?? null,
    };
  }
}
