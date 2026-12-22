import { Injectable } from '@nestjs/common';
import type { FlowEventPort } from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';

export const GARAGE_DEBTS_FLOW_EVENTS = {
  voucherChanged: 'GARAGE_VOUCHER_CHANGED',
  allocationChanged: 'GARAGE_ALLOCATION_CHANGED',
} as const;

/**
 * Cổng sự kiện luồng thu chi garage (chạy SAU commit). Hiện v2 chưa có nơi nghe: mọi ghi sổ nợ và chi phí
 * đã nằm trong transaction của phiếu, và v2 không gọi sang V1.
 */
@Injectable()
export class GarageDebtsFlowEventsService implements FlowEventPort<DebtFlowEvent> {
  publish(_events: DebtFlowEvent[]): Promise<void> {
    return Promise.resolve();
  }
}
