import { FinanceGraphService } from './finance-graph.service';

describe('FinanceGraphService', () => {
  it('đọc nút gốc theo đúng loại và chuyển user id cho lõi che quyền', async () => {
    const graphs = { build: jest.fn().mockResolvedValue('graph') };
    const reader = {
      root: jest.fn().mockResolvedValue(null),
      expand: jest.fn().mockResolvedValue({ nodes: [], edges: [] }),
      branchesOf: jest.fn().mockResolvedValue(new Map()),
    };
    const service = new FinanceGraphService(graphs as never, reader as never);

    await expect(service.build('BANK_TXN', 't1', 'u1')).resolves.toBe('graph');
    const [source, id, userId] = graphs.build.mock.calls[0];
    expect([id, userId]).toEqual(['t1', 'u1']);
    await source.root('t1');
    expect(reader.root).toHaveBeenCalledWith('BANK_TXN', 't1');
    await source.expand({ id: 't1' });
    expect(reader.expand).toHaveBeenCalledWith({ id: 't1' });
    await source.branchesOf([{ id: 't1', docType: 'BANK_TXN' }]);
    expect(reader.branchesOf).toHaveBeenCalledWith([
      { id: 't1', docType: 'BANK_TXN' },
    ]);
  });
});
