import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  assertNotBankLoanTransaction,
  isBankLoanCounterparty,
} from './bank-loan-counterparty';

describe('isBankLoanCounterparty', () => {
  it.each([
    [{ correspondentName: 'NGUYEN NGOC HUY' }],
    [
      {
        description:
          'TKThe :1053426120| tai Vietcombank. MBVCB.1.NGUYEN NGOC HUY chuyen tien',
      },
    ],
    [{ description: 'HUYNH ANH KHOA chuyen khoan' }],
    [{ correspondentAccount: '19034821929019' }],
    [{ description: 'CT tu 1 053426120 NGUYEN N' }],
    [{ correspondentName: 'Nguyễn Ngọc Huy' }],
  ])('nhận %j là vay vốn', (tx) => {
    expect(isBankLoanCounterparty(tx)).toBe(true);
  });

  it.each([
    [{ description: 'CT TNHH BAO BI QUANG CAO HOANG ANH TT HD SO 2249' }],
    [{ correspondentName: 'HUYNH VAN GIUM' }],
    [{ description: '', correspondentName: null, correspondentAccount: null }],
  ])('không nhận %j', (tx) => {
    expect(isBankLoanCounterparty(tx)).toBe(false);
  });
});

describe('assertNotBankLoanTransaction', () => {
  const query = jest.fn();
  const manager = { query } as unknown as EntityManager;
  beforeEach(() => query.mockReset());

  it('từ chối dòng sao kê của người cho vay', async () => {
    query.mockResolvedValue([
      {
        description: 'x',
        correspondent_name: 'NGUYEN NGOC HUY',
        correspondent_account: null,
      },
    ]);
    await expect(assertNotBankLoanTransaction(manager, 'b1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('cho qua dòng thường, dòng không có và id rỗng', async () => {
    query.mockResolvedValue([
      {
        description: 'TT HD 2249',
        correspondent_name: 'CT ABC',
        correspondent_account: null,
      },
    ]);
    await expect(
      assertNotBankLoanTransaction(manager, 'b1'),
    ).resolves.toBeUndefined();
    query.mockResolvedValue([]);
    await expect(
      assertNotBankLoanTransaction(manager, 'b2'),
    ).resolves.toBeUndefined();
    await assertNotBankLoanTransaction(manager, null);
    expect(query).toHaveBeenCalledTimes(2);
  });
});
