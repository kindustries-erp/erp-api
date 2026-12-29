import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

import type {
  FlowCommandMeta,
  FlowContext,
  FlowEventPort,
} from '@/v2/core/flows/base';
import type { NetoffFlowEvent } from '@/v2/core/flows/netoff';

import {
  type GarageFlowEvent,
  STATEMENT_NETTING,
  type StatementNettingPort,
  type StatementNettingScope,
} from '../ports/statement-netting.port';

const isNetoff = (event: GarageFlowEvent): event is NetoffFlowEvent =>
  event.type === 'NETOFF_ALLOCATED' || event.type === 'NETOFF_REVERSED';

/**
 * Nơi mọi lệnh thu chi garage gọi để phần sao kê cấn hóa đơn đi theo tiền. Chỉ lệnh ngoài cùng gọi `around`; các
 * hàm `...Within` không gọi, để lệnh ghép không cấn hai lần. Thiếu cài đặt thì ném lỗi, không bỏ qua.
 */
@Injectable()
export class StatementNettingGate implements FlowEventPort<GarageFlowEvent> {
  constructor(private readonly moduleRef: ModuleRef) {}

  around<T>(
    context: FlowContext<GarageFlowEvent>,
    meta: FlowCommandMeta,
    scope: StatementNettingScope,
    work: () => Promise<T>,
  ): Promise<T> {
    return this.port().around(context, meta, scope, work);
  }

  /** Chỉ phát phần cấn sao kê; sự kiện khác bỏ qua. */
  async publish(events: GarageFlowEvent[]): Promise<void> {
    const cash = events
      .filter(isNetoff)
      .filter((e) => e.documentType === 'CASHFLOW');
    if (cash.length) await this.port().publish(cash);
  }

  private port(): StatementNettingPort {
    return this.moduleRef.get<StatementNettingPort>(STATEMENT_NETTING, {
      strict: false,
    });
  }
}
