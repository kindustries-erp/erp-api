import { ConflictException } from '@nestjs/common';

import { internalFlowMeta } from '@/v2/core/flows/base';
import type {
  FlowIdempotencyPort,
  IdempotencyClaim,
} from '@/v2/core/platform/flow-idempotency';

import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';
import type {
  GarageDebtsFlowService,
  GarageVoucherFlowResult,
} from '../services/garage-debts-flow.service';

/** Kho khóa idempotency trong bộ nhớ cho integration spec (không rollback theo transaction). */
export function memoryIdempotency() {
  const saved = new Map<string, { hash: string; result: unknown }>();
  const idOf = (c: IdempotencyClaim) => `${c.operation}|${c.key}`;
  const store: FlowIdempotencyPort = {
    claim: (_m, c) => {
      const hit = saved.get(idOf(c));
      if (hit && hit.hash !== c.requestHash) throw new ConflictException();
      return Promise.resolve(hit?.result ?? null);
    },
    save: (_m, c, result) => {
      saved.set(idOf(c), { hash: c.requestHash, result });
      return Promise.resolve();
    },
  };
  return store as never;
}

const rowOf = (result: GarageVoucherFlowResult): CashflowVoucherGarageRow => {
  if (!result.data) throw new Error('Lệnh không trả dòng phiếu');
  return result.data;
};

/** Gọi lệnh phiếu như lệnh nội bộ và lấy thẳng dòng phiếu, cho spec chỉ quan tâm số tiền. */
export function voucherCommands(flow: GarageDebtsFlowService) {
  type Flow = GarageDebtsFlowService;
  return {
    recordVoucher: async (
      branchId: string | undefined,
      dto: Parameters<Flow['recordVoucher']>[1],
      actorId: string | null,
    ) =>
      rowOf(await flow.recordVoucher(branchId, dto, internalFlowMeta(actorId))),
    updateVoucher: async (
      branchId: string | undefined,
      id: string,
      dto: Parameters<Flow['updateVoucher']>[2],
      actorId: string | null,
    ) =>
      rowOf(
        await flow.updateVoucher(branchId, id, dto, internalFlowMeta(actorId)),
      ),
    changeVoucherStatus: async (
      branchId: string | undefined,
      id: string,
      next: Parameters<Flow['changeVoucherStatus']>[2],
      actorId: string | null,
    ) =>
      rowOf(
        await flow.changeVoucherStatus(
          branchId,
          id,
          next,
          internalFlowMeta(actorId),
        ),
      ),
    runFlowTransaction: flow.runFlowTransaction.bind(
      flow,
    ) as Flow['runFlowTransaction'],
    recordVoucherWithin: flow.recordVoucherWithin.bind(
      flow,
    ) as Flow['recordVoucherWithin'],
  };
}

/** Cổng cấn sao kê với hóa đơn không làm gì, cho spec chỉ quan tâm phiếu và công nợ. */
export const noNetting = () =>
  ({
    around: jest.fn(
      (
        _context: unknown,
        _meta: unknown,
        _scope: unknown,
        work: () => unknown,
      ) => work(),
    ),
    publish: jest.fn(() => Promise.resolve()),
  }) as never;
