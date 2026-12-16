import { Logger } from '@nestjs/common';

import {
  CASE_DEBTS_REFRESHER,
  refreshCaseDebts,
} from './case-debts-refresher.port';

describe('refreshCaseDebts', () => {
  it('gọi cổng sổ nợ V2 theo token', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    const get = jest.fn(() => ({ refreshCaseDebts: refresh }));
    await refreshCaseDebts({ get } as never, new Logger('t'), 'id1');
    expect(get).toHaveBeenCalledWith(CASE_DEBTS_REFRESHER, { strict: false });
    expect(refresh).toHaveBeenCalledWith('id1');
  });

  it('cổng lỗi chỉ ghi log; không có ModuleRef thì bỏ qua', async () => {
    const logger = new Logger('t');
    const warn = jest.spyOn(logger, 'warn').mockImplementation();
    const moduleRef = {
      get: () => ({
        refreshCaseDebts: () => Promise.reject(new Error('down')),
      }),
    };
    await expect(
      refreshCaseDebts(moduleRef as never, logger, 'id1'),
    ).resolves.toBeUndefined();
    await refreshCaseDebts(undefined, logger, 'id1');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
