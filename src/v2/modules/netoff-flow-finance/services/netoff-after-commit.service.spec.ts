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
  const postingFlow = { refreshQuietly: jest.fn() };
  const service = new NetoffAfterCommitService(
    dataSource as never,
    invoiceBranch as never,
    postingFlow as never,
  );
  return { service, dataSource, invoiceBranch, postingFlow };
}

describe('NetoffAfterCommitService', () => {
  it('gán chi nhánh khi dòng tiền có đúng một chi nhánh, dựng lại mỗi bút toán một lần', async () => {
    const { service, invoiceBranch, postingFlow } = setup();
    await service.publish([
      event('v1', 'i1'),
      event('v1', 'i2'),
      event('v2', 'i3'),
    ] as never);
    expect(invoiceBranch.assign).toHaveBeenCalledTimes(1);
    expect(invoiceBranch.assign).toHaveBeenCalledWith(['i1', 'i2'], ['b1'], {
      onlyIfUnassigned: true,
    });
    expect(postingFlow.refreshQuietly).toHaveBeenCalledWith('CASHFLOW', [
      'v1',
      'v2',
    ]);
  });

  it('lỗi sau commit không ném ra ngoài', async () => {
    const { service, dataSource } = setup();
    dataSource.query.mockRejectedValueOnce(new Error('db'));
    await expect(
      service.publish([event('v1', 'i1')] as never),
    ).resolves.toBeUndefined();
  });
});
