import { Injectable } from '@nestjs/common';

import type { FlowEventPort } from '@/v2/core/flows/base';
import type { DebtFlowEvent } from '@/v2/core/flows/debts';
import type { NetoffFlowEvent } from '@/v2/core/flows/netoff';
import { GarageDebtsFlowEventsService } from '@/v2/modules/cashflow-garage/services/garage-debts-flow-events.service';
import { CASHFLOW_SOURCE_TYPE } from '@/v2/modules/netoff-flow-finance/adapters/cashflow-netoff-source.adapter';
import { NetoffAfterCommitService } from '@/v2/modules/netoff-flow-finance/services/netoff-after-commit.service';

export type CaseSettlementEvent = DebtFlowEvent | NetoffFlowEvent;

const isNetoff = (event: CaseSettlementEvent): event is NetoffFlowEvent =>
  event.type === 'NETOFF_ALLOCATED' || event.type === 'NETOFF_REVERSED';

/**
 * Chia sự kiện của một lệnh về đúng nơi nhận đang có, để hạch toán dựng lại bút toán như khi làm từng bước.
 * Cấn hóa đơn vào khoản nợ không có việc sau commit nên bỏ qua.
 */
@Injectable()
export class CaseSettlementEventsService implements FlowEventPort<CaseSettlementEvent> {
  constructor(
    private readonly vouchers: GarageDebtsFlowEventsService,
    private readonly netoff: NetoffAfterCommitService,
  ) {}

  async publish(events: CaseSettlementEvent[]): Promise<void> {
    const netoff = events.filter(isNetoff);
    const cash = netoff.filter((e) => e.documentType === CASHFLOW_SOURCE_TYPE);
    const vouchers = events.filter((e): e is DebtFlowEvent => !isNetoff(e));
    // Cấn trừ trước: bút toán của phiếu dựng lại phải thấy trạng thái Có hóa đơn của dòng tiền.
    if (cash.length) await this.netoff.publish(cash);
    if (vouchers.length) await this.vouchers.publish(vouchers);
  }
}
