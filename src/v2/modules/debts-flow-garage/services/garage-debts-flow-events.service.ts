import { Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { DebtFlowEvent, DebtFlowEventPort } from '@/v2/core/debts-core';
import { GarageHubService } from '@/kgara-api-core/hub/garage-hub.service';
import { notifyOpexProjector } from '@/kgara-api-core/hub/opex-projector.port';

export const GARAGE_DEBTS_FLOW_EVENTS = {
  voucherChanged: 'GARAGE_VOUCHER_CHANGED',
  allocationChanged: 'GARAGE_ALLOCATION_CHANGED',
} as const;

/**
 * Cổng sự kiện luồng thu chi garage. Chạy SAU commit: đặt lại dự thu của các vụ việc bị ảnh hưởng
 * qua hub V1, và chiếu opex V1 sinh từ phiếu (mirror đã ghi trong transaction) sang opex V2.
 * Lỗi chỉ được lõi ghi log, không làm hỏng giao dịch đã commit.
 */
@Injectable()
export class GarageDebtsFlowEventsService implements DebtFlowEventPort {
  private readonly logger = new Logger(GarageDebtsFlowEventsService.name);

  constructor(
    private readonly hub: GarageHubService,
    @Optional()
    private readonly moduleRef?: ModuleRef,
  ) {}

  async publish(event: DebtFlowEvent): Promise<void> {
    if (
      event.type === GARAGE_DEBTS_FLOW_EVENTS.voucherChanged &&
      event.documentId
    ) {
      await notifyOpexProjector(this.moduleRef, this.logger, (p) =>
        p.projectByVoucher(event.documentId),
      );
    }
    const ids = event.payload?.caseIds;
    if (!Array.isArray(ids)) return;
    for (const caseId of new Set(ids.filter((id) => typeof id === 'string'))) {
      await this.hub.handleCaseReceiptChanged(caseId);
    }
  }
}
