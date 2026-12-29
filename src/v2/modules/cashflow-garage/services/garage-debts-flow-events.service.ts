import { Injectable } from '@nestjs/common';
import type { FlowEventPort } from '@/v2/core/flows/base';
import { FlowEventBus } from '@/v2/core/platform/flow-events';

import type { GarageFlowEvent } from '../ports/statement-netting.port';
import { StatementNettingGate } from './statement-netting.gate';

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
export class GarageDebtsFlowEventsService implements FlowEventPort<GarageFlowEvent> {
  constructor(
    private readonly bus: FlowEventBus,
    private readonly netting: StatementNettingGate,
  ) {}

  async publish(events: GarageFlowEvent[]): Promise<void> {
    // Cấn trừ trước: bút toán của phiếu dựng lại phải thấy trạng thái Có hóa đơn của dòng tiền.
    await this.netting.publish(events);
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
