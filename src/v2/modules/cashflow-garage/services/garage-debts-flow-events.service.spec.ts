import { GarageDebtsFlowEventsService } from './garage-debts-flow-events.service';

describe('GarageDebtsFlowEventsService', () => {
  const event = (payload?: Record<string, unknown>) => ({
    type: 'GARAGE_VOUCHER_CHANGED',
    documentType: 'X',
    documentId: 'v1',
    payload,
  });

  it('đặt lại dự thu cho từng vụ việc bị ảnh hưởng, mỗi vụ một lần', async () => {
    const hub = { handleCaseReceiptChanged: jest.fn().mockResolvedValue({}) };
    await new GarageDebtsFlowEventsService(hub as never).publish(
      event({ caseIds: ['a', 'b', 'a', 7] }),
    );
    expect(hub.handleCaseReceiptChanged.mock.calls).toEqual([['a'], ['b']]);
  });

  it('không có caseIds thì không làm gì', async () => {
    const hub = { handleCaseReceiptChanged: jest.fn() };
    const svc = new GarageDebtsFlowEventsService(hub as never);
    await svc.publish(event());
    await svc.publish(event({ caseIds: 'x' }));
    expect(hub.handleCaseReceiptChanged).not.toHaveBeenCalled();
  });
  it('phiếu đổi: chiếu opex V2 theo phiếu (sau commit); sự kiện khác thì không', async () => {
    const hub = { handleCaseReceiptChanged: jest.fn() };
    const projector = { projectByVoucher: jest.fn().mockResolvedValue({}) };
    const moduleRef = { get: jest.fn(() => projector) };
    const svc = new GarageDebtsFlowEventsService(
      hub as never,
      moduleRef as never,
    );
    await svc.publish(event());
    expect(moduleRef.get).toHaveBeenCalledWith('GARAGE_OPEX_PROJECTOR', {
      strict: false,
    });
    expect(projector.projectByVoucher).toHaveBeenCalledWith('v1');

    projector.projectByVoucher.mockClear();
    await svc.publish({ ...event(), type: 'GARAGE_ALLOCATION_CHANGED' });
    expect(projector.projectByVoucher).not.toHaveBeenCalled();
  });

  it('cổng opex lỗi không chặn đặt lại dự thu', async () => {
    const hub = { handleCaseReceiptChanged: jest.fn().mockResolvedValue({}) };
    const moduleRef = {
      get: () => ({
        projectByVoucher: () => Promise.reject(new Error('down')),
      }),
    };
    await new GarageDebtsFlowEventsService(
      hub as never,
      moduleRef as never,
    ).publish(event({ caseIds: ['a'] }));
    expect(hub.handleCaseReceiptChanged).toHaveBeenCalledWith('a');
  });
});
