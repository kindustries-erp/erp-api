import type { DataSource } from 'typeorm';

import type { SuggestionVoucher } from '@/v2/core/cashflow-links-flow-core';

import type { CashflowNetoffSourceAdapter } from '../adapters/cashflow-netoff-source.adapter';
import type { NetoffLedgerAdapter } from '../adapters/netoff-ledger.adapter';
import { NETOFF_CANDIDATES_SQL } from '../helpers/netoff-flow.sql';
import type { NetoffFlowCommandService } from './netoff-flow-command.service';
import { NetoffFlowQueryService } from './netoff-flow-query.service';

const voucher = {
  id: 'v1',
  direction: 'IN',
  amount: 2000000,
  transDate: '2026-12-10',
  partnerId: null,
  description: 'TT',
} as SuggestionVoucher;

function setup() {
  const query = jest.fn().mockResolvedValue([]);
  const manager = {};
  const dataSource = {
    query,
    manager,
    transaction: (work: (m: unknown) => unknown) => work(manager),
  } as unknown as DataSource;
  const sources = {
    lock: jest
      .fn()
      .mockResolvedValue([
        { id: 'v1', code: 'BNK-1', direction: 'IN', amount: 2000000 },
      ]),
  } as unknown as CashflowNetoffSourceAdapter;
  const ledger = {
    usedBySource: jest.fn().mockResolvedValue(new Map()),
  } as unknown as NetoffLedgerAdapter;
  const service = new NetoffFlowQueryService(
    dataSource,
    {} as NetoffFlowCommandService,
    sources,
    ledger,
  );
  const candidateParams = () =>
    (
      query.mock.calls.find(([sql]) => sql === NETOFF_CANDIDATES_SQL) as [
        string,
        unknown[],
      ]
    )[1];
  return { service, candidateParams };
}

describe('NetoffFlowQueryService.suggestions', () => {
  it('từ khóa là số tiền: truyền cả mẫu chữ và mẫu số', async () => {
    const { service, candidateParams } = setup();
    await service.suggestions(voucher, { search: ' 1.500.000 ' });
    expect(candidateParams().slice(6)).toEqual(['%1.500.000%', '%1500000%']);
  });

  it('không có từ khóa: gợi ý theo dấu hiệu', async () => {
    const { service, candidateParams } = setup();
    await service.suggestions(voucher, {});
    expect(candidateParams().slice(6)).toEqual([null, null]);
  });
});
