import { FlowEventBus } from '@/v2/core/platform/flow-events';

import { NetoffAfterCommitService } from './netoff-after-commit.service';

const event = (documentId: string, targetId: string) => ({
  type: 'NETOFF_ALLOCATED',
  documentId,
  actorId: 'u1',
  payload: { targetType: 'INVOICE', targetId, amount: 100 },
});

function setup() {
  const dataSource = {
    query: jest.fn(async () => [
      { id: 'v1', branch_ids: ['b1'] },
      { id: 'v2', branch_ids: ['b1', 'b2'] },
    ]),
  };
  const invoiceBranch = { assign: jest.fn() };
  // Bus thật để kiểm cả việc gộp: mỗi dòng tiền chỉ báo một lần.
  const bus = new FlowEventBus();
  const changed = jest.fn(() => Promise.resolve());
  bus.subscribe('DOCUMENT_CHANGED', 'spec', changed);
  const service = new NetoffAfterCommitService(
    dataSource as never,
    invoiceBranch as never,
    bus,
  );
  return { service, dataSource, invoiceBranch, changed };
}

describe('NetoffAfterCommitService', () => {
  it('gán chi nhánh khi dòng tiền có đúng một chi nhánh, báo mỗi dòng tiền đã đổi một lần', async () => {
    const { service, invoiceBranch, changed } = setup();
    await service.publish([
      event('v1', 'i1'),
      event('v1', 'i2'),
      event('v2', 'i3'),
    ] as never);
    expect(invoiceBranch.assign).toHaveBeenCalledTimes(1);
    expect(invoiceBranch.assign).toHaveBeenCalledWith(['i1', 'i2'], ['b1'], {
      onlyIfUnassigned: true,
    });
    expect(changed.mock.calls).toEqual([
      [
        {
          type: 'DOCUMENT_CHANGED',
          scope: 'CASHFLOW',
          ids: ['v1', 'v2'],
          actorId: 'u1',
        },
      ],
    ]);
  });

  it('cấn vào hóa đơn: đánh dấu Có HĐ cho dòng tiền đã cấn hết, một lần mỗi dòng', async () => {
    const { service, dataSource } = setup();
    await service.publish([event('v1', 'i1'), event('v1', 'i2')] as never);
    const calls = dataSource.query.mock.calls as unknown as [string, unknown][];
    const mark = calls.find(([sql]) => sql.includes("invoice_status = 'HAS'"));
    expect(mark?.[1]).toEqual([['v1']]);
  });

  it('lỗi sau commit không ném ra ngoài', async () => {
    const { service, dataSource, changed } = setup();
    dataSource.query.mockRejectedValueOnce(new Error('db'));
    await expect(
      service.publish([event('v1', 'i1')] as never),
    ).resolves.toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
