import { NotFoundException } from '@nestjs/common';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { GarageReconQueryService } from './garage-recon-query.service';

const batch = (
  over: Partial<ReconciliationBatchGarage> = {},
): ReconciliationBatchGarage =>
  ({
    id: 'b1',
    kind: 'UPLOAD',
    status: 'PREVIEWED',
    parentId: 'e1',
    branchId: 'br1',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    caseIds: ['c1', 'c2'],
    fileName: 'up.xlsx',
    changes: [{ id: 'create:3' }],
    snapshot: { errors: [{ rowNumber: 5, message: 'x' }] },
    actorId: 'u1',
    appliedAt: null,
    createdAt: new Date('2026-12-17T00:00:00Z'),
    ...over,
  }) as ReconciliationBatchGarage;

function setup(rows: ReconciliationBatchGarage[] = [batch()]) {
  const qb = {
    select: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([rows, rows.length]),
  };
  const batches = {
    findOne: jest.fn().mockResolvedValue(rows[0] ?? null),
    createQueryBuilder: () => qb,
  };
  const users = {
    find: jest.fn().mockResolvedValue([{ id: 'u1', fullName: 'Kế toán A' }]),
  };
  const service = new GarageReconQueryService(batches as never, users as never);
  return { service, qb };
}

describe('GarageReconQueryService', () => {
  it('lịch sử: lọc chi nhánh và PDV, tên người làm, phân trang', async () => {
    const { service, qb } = setup();
    const out = await service.history({
      page: 2,
      limit: 10,
      branchId: 'br1',
      caseId: 'c1',
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.andWhere).toHaveBeenCalledWith('b.branchId = :branchId', {
      branchId: 'br1',
    });
    expect(qb.andWhere).toHaveBeenCalledWith(
      'b.caseIds @> CAST(:caseIds AS jsonb)',
      {
        caseIds: '["c1"]',
      },
    );
    expect(out.items[0]).toMatchObject({
      id: 'b1',
      caseCount: 2,
      changeCount: 1,
      actorName: 'Kế toán A',
    });
    expect(out.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it('không chọn chi nhánh/PDV thì không lọc', async () => {
    const { service, qb } = setup();
    await service.history({ page: 1, limit: 20, branchId: null, caseId: null });
    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('require: lô chi nhánh khác hoặc không có thì 404; chi tiết kèm lỗi dòng', async () => {
    const { service } = setup();
    await expect(service.require('b1', 'br9')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const found = await service.require('b1', 'br1');
    const detail = await service.detail(found);
    expect(detail).toMatchObject({
      changes: [{ id: 'create:3' }],
      errors: [{ rowNumber: 5, message: 'x' }],
    });
    await expect(setup([]).service.require('x', null)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
