import { GarageProcurementProcessEventsService } from './garage-procurement-process-events.service';

function setup(order: unknown) {
  const createForUser = jest.fn().mockResolvedValue(undefined);
  const dataSource = {
    getRepository: () => ({ findOne: jest.fn().mockResolvedValue(order) }),
  };
  const bus = { publish: jest.fn() };
  const svc = new GarageProcurementProcessEventsService(
    dataSource as never,
    { createForUser } as never,
    bus as never,
  );
  return { svc, createForUser, bus };
}

const base = {
  documentType: 'GOODS_RECEIPT_GARAGE',
  documentId: 'r1',
  actorId: 'receiver',
  payload: { orderId: 'o1' },
};

describe('GarageProcurementProcessEventsService', () => {
  it('báo người tạo đơn mua khi phiếu nhập được ghi sổ', async () => {
    const { svc, createForUser } = setup({
      id: 'o1',
      orderNo: 'PO-1',
      createdBy: 'creator',
    });
    await svc.publish([{ ...base, type: 'GOODS_RECEIPT_POSTED' }]);
    expect(createForUser).toHaveBeenCalledWith(
      'creator',
      expect.objectContaining({
        target: expect.objectContaining({
          module: 'PROCUREMENT_ORDER_GARAGE',
          id: 'o1',
        }),
      }),
    );
  });

  it('báo hạch toán nhóm STOCK cho phiếu nhập vừa ghi sổ hoặc hủy', async () => {
    const { svc, bus } = setup(null);
    await svc.publish([{ ...base, type: 'GOODS_RECEIPT_POSTED' }]);
    expect(bus.publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'STOCK',
        ids: ['r1'],
        actorId: 'receiver',
      },
    ]);
  });

  it('không tự báo cho chính người thao tác', async () => {
    const { svc, createForUser } = setup({
      id: 'o1',
      orderNo: 'PO-1',
      createdBy: 'receiver',
    });
    await svc.publish([{ ...base, type: 'GOODS_RECEIPT_POSTED' }]);
    expect(createForUser).not.toHaveBeenCalled();
  });

  it('bỏ qua sự kiện lạ hoặc không có đơn mua', async () => {
    const { svc, createForUser } = setup(null);
    await svc.publish([
      { ...base, type: 'OTHER' },
      { ...base, type: 'GOODS_RECEIPT_POSTED', payload: { orderId: null } },
      { ...base, type: 'GOODS_RECEIPT_CANCELLED' },
    ]);
    expect(createForUser).not.toHaveBeenCalled();
  });
});
