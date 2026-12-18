import { getMetadataArgsStorage } from 'typeorm';

import { countApplied } from '../contracts/reconciliation-batch.contract';
import { BaseReconciliationBatchEntity } from './base-reconciliation-batch.entity';

describe('BaseReconciliationBatchEntity', () => {
  const columns = getMetadataArgsStorage()
    .filterColumns(BaseReconciliationBatchEntity)
    .map((c) => c.options.name ?? c.propertyName);

  it('khai đủ cột vòng đời lô, gồm cột đếm', () => {
    expect(columns).toEqual(
      expect.arrayContaining([
        'kind',
        'status',
        'parent_id',
        'file_name',
        'file_attachment_id',
        'snapshot',
        'changes',
        'change_count',
        'applied_count',
        'actor_id',
        'applied_at',
      ]),
    );
  });

  it('không gắn @Entity (module con đặt tên bảng)', () => {
    const tables = getMetadataArgsStorage().tables.filter(
      (t) => t.target === BaseReconciliationBatchEntity,
    );
    expect(tables).toHaveLength(0);
  });

  it('countApplied chỉ đếm mục có applied = true', () => {
    expect(
      countApplied([
        { applied: true },
        { applied: false },
        {},
        { applied: true },
      ]),
    ).toBe(2);
  });
});
