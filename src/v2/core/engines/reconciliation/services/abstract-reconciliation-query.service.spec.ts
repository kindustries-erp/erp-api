import { NotFoundException } from '@nestjs/common';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import { FileOwnerType } from '../../../platform/file-attachments';
import type { FileOwnerRegistry } from '../../../platform/file-attachments';
import { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';
import { BaseReconciliationFileOwnerPolicy } from '../helpers/base-reconciliation-file-owner.policy';
import { reconciliationAudit } from '../helpers/reconciliation-audit.helper';
import {
  AbstractReconciliationQueryService,
  hasResultFile,
} from './abstract-reconciliation-query.service';

class TestBatch extends BaseReconciliationBatchEntity {}

class TestQuery extends AbstractReconciliationQueryService<TestBatch> {
  constructor(repo: Repository<TestBatch>) {
    super(repo);
  }
  actorNames = jest.fn().mockResolvedValue(new Map([['u-1', 'Kế toán A']]));
  history(qb: SelectQueryBuilder<TestBatch>) {
    return this.page(qb, { page: 2, limit: 10 }, ['dateFrom']);
  }
}

const row = (patch: Partial<TestBatch> = {}) =>
  Object.assign(new TestBatch(), {
    id: 'b-1',
    kind: 'UPLOAD',
    status: 'APPLIED',
    parentId: 'e-1',
    fileName: 'a.xlsx',
    changeCount: 3,
    appliedCount: 2,
    actorId: 'u-1',
    snapshot: { errors: [{ rowNumber: 4 }] },
    changes: [{ id: 'c1' }],
    ...patch,
  });

function qbOf(rows: TestBatch[], total: number) {
  const qb = {
    alias: 'b',
    select: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([rows, total]),
  };
  return qb;
}

describe('AbstractReconciliationQueryService', () => {
  it('lịch sử chọn cột đếm, không chọn changes, phân trang đúng', async () => {
    const service = new TestQuery({} as Repository<TestBatch>);
    const qb = qbOf([row()], 21);
    const out = await service.history(
      qb as unknown as SelectQueryBuilder<TestBatch>,
    );
    const columns = qb.select.mock.calls[0][0] as string[];
    expect(columns).toEqual(
      expect.arrayContaining(['b.changeCount', 'b.appliedCount', 'b.dateFrom']),
    );
    expect(columns).not.toContain('b.changes');
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(out.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 21,
      totalPages: 3,
    });
    expect(out.items[0]).toMatchObject({
      changeCount: 3,
      appliedCount: 2,
      hasResultFile: true,
      actorName: 'Kế toán A',
    });
  });

  it('không có người thao tác thì không tra tên', async () => {
    const service = new TestQuery({} as Repository<TestBatch>);
    await service.history(
      qbOf(
        [row({ actorId: null })],
        1,
      ) as unknown as SelectQueryBuilder<TestBatch>,
    );
    expect(service.actorNames).not.toHaveBeenCalled();
  });

  it('detail kèm changes và errors', async () => {
    const service = new TestQuery({} as Repository<TestBatch>);
    const out = await service.detail(row());
    expect(out.changes).toEqual([{ id: 'c1' }]);
    expect(out.errors).toEqual([{ rowNumber: 4 }]);
  });

  it('require báo 404', async () => {
    const repo = { findOne: jest.fn().mockResolvedValue(null) };
    const service = new TestQuery(repo as unknown as Repository<TestBatch>);
    await expect(service.require('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('hasResultFile chỉ đúng với lô upload đã áp hoặc đã hoàn tác', () => {
    expect(hasResultFile({ kind: 'UPLOAD', status: 'REVERTED' })).toBe(true);
    expect(hasResultFile({ kind: 'UPLOAD', status: 'PREVIEWED' })).toBe(false);
    expect(hasResultFile({ kind: 'EXPORT', status: 'APPLIED' })).toBe(false);
  });
});

class TestPolicy extends BaseReconciliationFileOwnerPolicy<TestBatch> {
  constructor(repo: Repository<TestBatch>, registry: FileOwnerRegistry) {
    super(FileOwnerType.NETOFF_RECONCILIATION, repo, registry);
  }
}

describe('BaseReconciliationFileOwnerPolicy', () => {
  it('đăng ký owner, cho 2 file, 404 khi không có lô', async () => {
    const registry = { register: jest.fn() };
    const repo = { exists: jest.fn().mockResolvedValue(false) };
    const policy = new TestPolicy(
      repo as unknown as Repository<TestBatch>,
      registry as unknown as FileOwnerRegistry,
    );
    policy.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(policy);
    expect(policy.maxFilesPerOwner()).toBe(2);
    await expect(policy.assertExists('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('reconciliationAudit', () => {
  it('giữ đúng mã đã lưu của hai luồng', () => {
    expect(reconciliationAudit('NETOFF_').DISCARD).toBe(
      'NETOFF_RECONCILIATION_DISCARD',
    );
    expect(reconciliationAudit().APPLY).toBe('RECONCILIATION_APPLY');
  });
});
