import type { ModuleRef } from '@nestjs/core';

import { CashflowPartnerJournalService } from './cashflow-partner-journal.service';

function setup(refresh = jest.fn()) {
  const get = jest.fn(() => ({
    refreshJournalEntriesForBankTransaction: refresh,
  }));
  const service = new CashflowPartnerJournalService({
    get,
  } as unknown as ModuleRef);
  return { service, get, refresh };
}

describe('CashflowPartnerJournalService', () => {
  it('làm mới mỗi dòng một lần', async () => {
    const { service, refresh } = setup();
    await service.refresh(['v1', 'v1', 'v2']);
    expect(refresh.mock.calls).toEqual([['v1'], ['v2']]);
  });

  it('không có dòng nào thì không làm gì', async () => {
    const { service, get } = setup();
    await service.refresh([]);
    expect(get).not.toHaveBeenCalled();
  });

  it('lỗi hạch toán không làm hỏng lệnh đã ghi', async () => {
    const { service, refresh } = setup(
      jest.fn().mockRejectedValue(new Error('x')),
    );
    await expect(service.refresh(['v1', 'v2'])).resolves.toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
