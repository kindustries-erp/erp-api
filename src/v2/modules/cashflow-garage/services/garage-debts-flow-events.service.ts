import { Injectable } from '@nestjs/common';
import type { FlowEventPort } from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';
import { FlowEventBus } from '@/v2/core/platform/flow-events';

export const GARAGE_DEBTS_FLOW_EVENTS = {
  voucherChanged: 'GARAGE_VOUCHER_CHANGED',
  allocationChanged: 'GARAGE_ALLOCATION_CHANGED',
} as const;

/**
 * Cổng sự kiện luồng thu chi garage (chạy SAU commit). Ghi sổ nợ và chi phí đã nằm trong transaction của
 * phiếu, v2 không gọi sang V1. Phiếu vừa đổi (tạo, sửa, đổi trạng thái, gắn hoặc gỡ dòng tiền kế toán)
 * được báo cho hạch toán để dựng hoặc gỡ bút toán phiếu chi theo đơn mua.
 */
@Injectable()
export class GarageDebtsFlowEventsService implements FlowEventPort<DebtFlowEvent> {
  constructor(private readonly bus: FlowEventBus) {}

  async publish(events: DebtFlowEvent[]): Promise<void> {
    const ids = [
      ...new Set(
        events
          .filter((e) => e.type === GARAGE_DEBTS_FLOW_EVENTS.voucherChanged)
          .map((e) => e.documentId)
          .filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return;
    await this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'STOCK', ids, actorId: null },
    ]);
  }
}
