import { GarageCaseDebtsRefresherService } from './garage-case-debts-refresher.service';

describe('GarageCaseDebtsRefresherService', () => {
  it('tính lại sổ nợ của vụ việc trong một transaction', async () => {
    const manager = {};
    const dataSource = {
      transaction: jest.fn((work: (m: unknown) => Promise<void>) =>
        work(manager),
      ),
    };
    const sync = { syncCase: jest.fn().mockResolvedValue(undefined) };

    await new GarageCaseDebtsRefresherService(
      dataSource as never,
      sync as never,
    ).refreshCaseDebts('case-1');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(sync.syncCase).toHaveBeenCalledWith(manager, 'case-1');
  });
});
