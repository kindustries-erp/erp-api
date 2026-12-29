import type { FlowEventBus } from '@/v2/core/platform/flow-events';
import { noNetting } from '../testing/voucher-flow.testing';
import { GarageDebtsFlowEventsService } from './garage-debts-flow-events.service';

const setup = () => {
  const publish = jest.fn().mockResolvedValue(undefined);
  const service = new GarageDebtsFlowEventsService(
    {
      publish,
    } as unknown as FlowEventBus,
    noNetting(),
  );
  return { service, publish };
};

describe('GarageDebtsFlowEventsService', () => {
  it('phiếu vừa đổi: báo hạch toán một lần cho mỗi phiếu', async () => {
    const { service, publish } = setup();
    const event = {
      type: 'GARAGE_VOUCHER_CHANGED',
      documentType: 'CASHFLOW_VOUCHER_GARAGE',
      payload: { caseIds: ['a'] },
    };
    await service.publish([
      { ...event, documentId: 'v1' },
      { ...event, documentId: 'v1' },
      { ...event, documentId: 'v2' },
    ]);
    expect(publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'STOCK',
        ids: ['v1', 'v2'],
        actorId: null,
      },
    ]);
  });

  it('sự kiện phân bổ công nợ không liên quan hạch toán phiếu chi: không báo', async () => {
    const { service, publish } = setup();
    await service.publish([
      {
        type: 'GARAGE_ALLOCATION_CHANGED',
        documentType: 'X',
        documentId: 'd1',
        payload: {},
      },
    ]);
    expect(publish).not.toHaveBeenCalled();
  });
});
