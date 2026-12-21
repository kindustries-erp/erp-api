import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';
import {
  AbstractReconciliationBatchService,
  RECONCILIATION_LOCK_MESSAGES,
  withCounts,
} from './abstract-reconciliation-batch.service';

class TestBatch extends BaseReconciliationBatchEntity {}

class TestBatchService extends AbstractReconciliationBatchService<TestBatch> {
  constructor() {
    super(TestBatch);
  }
}

function setup(found: Partial<TestBatch> | null) {
  const repo = {
    findOne: jest.fn().mockResolvedValue(found),
    update: jest.fn().mockResolvedValue(undefined),
    create: jest.fn((v: unknown) => v),
    save: jest.fn((v: unknown) =>
      Promise.resolve({ id: 'rev-1', ...(v as object) }),
    ),
  };
  const manager = {
    getRepository: jest.fn().mockReturnValue(repo),
  } as unknown as EntityManager;
  return { repo, manager, service: new TestBatchService() };
}

const batch = (patch: Partial<TestBatch> = {}) =>
  Object.assign(new TestBatch(), {
    id: 'b-1',
    kind: 'UPLOAD',
    status: 'PREVIEWED',
    parentId: 'exp-1',
    ...patch,
  });

describe('AbstractReconciliationBatchService', () => {
  it('lock khóa pessimistic_write lô UPLOAD', async () => {
    const { repo, manager, service } = setup(batch());
    await service.lock(manager, 'b-1', 'PREVIEWED');
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 'b-1', kind: 'UPLOAD' },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('lock báo 404 khi không có lô, 409 khi sai trạng thái', async () => {
    await expect(
      setup(null).service.lock(setup(null).manager, 'x', 'PREVIEWED'),
    ).rejects.toBeInstanceOf(NotFoundException);
    const { manager, service } = setup(batch({ status: 'APPLIED' }));
    await expect(service.lock(manager, 'b-1', 'PREVIEWED')).rejects.toEqual(
      new ConflictException(RECONCILIATION_LOCK_MESSAGES.PREVIEWED),
    );
  });

  it('discard đổi lô chờ sang DISCARDED', async () => {
    const { repo, manager, service } = setup(batch());
    const out = await service.discard(manager, 'b-1');
    expect(repo.update).toHaveBeenCalledWith('b-1', { status: 'DISCARDED' });
    expect(out.status).toBe('DISCARDED');
  });

  it('discardSiblings chỉ bỏ lô chờ khác cùng file xuất', async () => {
    const { repo, manager, service } = setup(null);
    await service.discardSiblings(manager, { id: 'b-1', parentId: 'exp-1' });
    const [where, patch] = repo.update.mock.calls[0];
    expect(where).toMatchObject({
      kind: 'UPLOAD',
      status: 'PREVIEWED',
      parentId: 'exp-1',
    });
    expect(where.id).toBeDefined();
    expect(patch).toEqual({ status: 'DISCARDED' });
  });

  it('discardSiblings bỏ qua lô không có lô xuất', async () => {
    const { repo, manager, service } = setup(null);
    await service.discardSiblings(manager, { id: 'b-1', parentId: null });
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('markApplied ghi applied, cột đếm và kết quả module', async () => {
    const { repo, manager, service } = setup(null);
    const b = batch();
    const out = await service.markApplied(
      manager,
      b,
      [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] as {
        id: string;
        voucherId?: string;
      }[],
      new Set(['c1', 'c3']),
      (c) => (c.id === 'c1' ? { voucherId: 'v1' } : {}),
    );
    expect(out).toEqual([
      { id: 'c1', voucherId: 'v1', applied: true },
      { id: 'c2', applied: false },
      { id: 'c3', applied: true },
    ]);
    expect(repo.update.mock.calls[0][1]).toMatchObject({
      status: 'APPLIED',
      changeCount: 3,
      appliedCount: 2,
    });
    expect(b.status).toBe('APPLIED');
  });

  it('createRevert chép phạm vi, luôn APPLIED và đủ cột đếm', async () => {
    const { manager, service } = setup(null);
    const out = await service.createRevert(
      manager,
      batch({ status: 'APPLIED' }),
      [{ id: 'c1' }],
      'u-1',
      { fileName: 'x.xlsx' },
    );
    expect(out).toMatchObject({
      kind: 'REVERT',
      status: 'APPLIED',
      parentId: 'b-1',
      fileName: 'x.xlsx',
      changeCount: 1,
      appliedCount: 1,
      actorId: 'u-1',
    });
  });

  it('withCounts đếm thay đổi và mục đã áp', () => {
    expect(withCounts([{ applied: true }, {}])).toEqual({
      changeCount: 2,
      appliedCount: 1,
    });
  });
});
