import type { EntityManager } from 'typeorm';

import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { syncCaseCollection } from './case-collection.sync';

function build(cases: Record<string, object>, received = '300') {
  const repo = {
    findOne: jest.fn(
      async ({ where }: { where: { id: string } }) => cases[where.id] ?? null,
    ),
    update: jest.fn(),
  };
  const manager = {
    getRepository: () => repo,
    query: jest.fn(async () => [{ amount: received }]),
  } as unknown as EntityManager;
  return { manager, repo };
}

const completed = (over: object = {}) => ({
  origin: CaseOrigin.KGARA_SYNC,
  status: CaseStatus.COMPLETED,
  totalAmountWithTax: '1000.00',
  overrides: {},
  ...over,
});

describe('syncCaseCollection', () => {
  it('ghi đã thu và còn thu của vụ việc hoàn thành', async () => {
    const { manager, repo } = build({ a: completed() });
    await syncCaseCollection(manager, ['a']);
    expect(repo.update).toHaveBeenCalledWith(
      { id: 'a' },
      { paidAmount: '300.00', outstandingAmount: '700.00' },
    );
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 'a' },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('thu dư thì còn thu bằng 0; chưa hoàn thành thì để trống', async () => {
    const { manager, repo } = build(
      { a: completed(), b: completed({ status: CaseStatus.INTAKE }) },
      '1500',
    );
    await syncCaseCollection(manager, ['b', 'a', 'b', null]);
    expect(repo.update.mock.calls).toEqual([
      [{ id: 'a' }, { paidAmount: '1500.00', outstandingAmount: '0.00' }],
      [{ id: 'b' }, { paidAmount: '1500.00', outstandingAmount: null }],
    ]);
  });

  it('giữ cột đã sửa đè và bỏ qua vụ việc không còn', async () => {
    const { manager, repo } = build({
      a: completed({ overrides: { paidAmount: true } }),
    });
    await syncCaseCollection(manager, ['a', 'missing']);
    expect(repo.update.mock.calls).toEqual([
      [{ id: 'a' }, { outstandingAmount: '700.00' }],
    ]);
  });

  it('bỏ qua phiếu NATIVE (đã thu lấy từ sổ nợ V2)', async () => {
    const { manager, repo } = build({
      n: completed({ origin: CaseOrigin.NATIVE }),
    });
    await syncCaseCollection(manager, ['n']);
    expect(repo.update).not.toHaveBeenCalled();
  });
});
