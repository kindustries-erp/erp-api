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
  const accounting = { refreshJournalEntriesForBankTransaction: jest.fn() };
  const service = new NetoffAfterCommitService(
    dataSource as never,
    invoiceBranch as never,
    accounting as never,
  );
  return { service, dataSource, invoiceBranch, accounting };
}

describe('NetoffAfterCommitService', () => {
  it('gán chi nhánh khi dòng tiền có đúng một chi nhánh, làm mới mỗi bút toán một lần', async () => {
    const { service, invoiceBranch, accounting } = setup();
    await service.publish([
      event('v1', 'i1'),
      event('v1', 'i2'),
      event('v2', 'i3'),
    ] as never);
    expect(invoiceBranch.assign).toHaveBeenCalledTimes(1);
    expect(invoiceBranch.assign).toHaveBeenCalledWith(['i1', 'i2'], ['b1'], {
      onlyIfUnassigned: true,
    });
    expect(
      accounting.refreshJournalEntriesForBankTransaction.mock.calls,
    ).toEqual([['v1'], ['v2']]);
  });

  it('lỗi sau commit không ném ra ngoài', async () => {
    const { service, dataSource, accounting } = setup();
    dataSource.query.mockRejectedValueOnce(new Error('db'));
    accounting.refreshJournalEntriesForBankTransaction.mockRejectedValueOnce(
      new Error('kế toán'),
    );
    await expect(
      service.publish([event('v1', 'i1')] as never),
    ).resolves.toBeUndefined();
  });
});
