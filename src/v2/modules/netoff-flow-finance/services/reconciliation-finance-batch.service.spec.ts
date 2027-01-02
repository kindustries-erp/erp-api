import { ReconciliationFinanceBatchService } from './reconciliation-finance-batch.service';

describe('ReconciliationFinanceBatchService', () => {
  const setup = () => {
    const repo = {
      findOne: jest.fn().mockResolvedValue({
        id: 's',
        draftVersion: 4,
        draft: [{ id: 'a' }, { id: 'b' }, { id: 'memo' }],
      }),
      update: jest.fn(),
    };
    return { repo, manager: { getRepository: () => repo } as never };
  };

  it('ghi xong thì bỏ đúng mục đã ghi khỏi nháp, mục khác và ghi chú riêng còn', async () => {
    const { repo, manager } = setup();
    await new ReconciliationFinanceBatchService().clearAppliedDraft(
      manager,
      { channel: 'WEB', parentId: 's' } as never,
      new Set(['a']),
    );
    expect(repo.update).toHaveBeenCalledWith(
      { id: 's' },
      { draft: [{ id: 'b' }, { id: 'memo' }], draftVersion: 5 },
    );
  });

  it('lô từ file thì không đụng nháp', async () => {
    const { repo, manager } = setup();
    await new ReconciliationFinanceBatchService().clearAppliedDraft(
      manager,
      { channel: 'FILE', parentId: 's' } as never,
      new Set(['a']),
    );
    expect(repo.update).not.toHaveBeenCalled();
  });
});
