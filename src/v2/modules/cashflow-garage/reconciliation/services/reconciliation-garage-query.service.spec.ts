import { NotFoundException } from '@nestjs/common';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import { ReconciliationGarageQueryService } from './reconciliation-garage-query.service';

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
    changeCount: 1,
    appliedCount: 0,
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
    where: jest.fn().mockReturnThis(),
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
  const service = new ReconciliationGarageQueryService(
    batches as never,
    users as never,
  );
  return { service, qb };
}

describe('ReconciliationGarageQueryService', () => {
  it('lịch sử: lọc PDV, không lọc chi nhánh, tên người làm, phân trang', async () => {
    const { service, qb } = setup();
    const out = await service.history({
      page: 2,
      limit: 10,
      caseId: 'c1',
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.andWhere).toHaveBeenCalledTimes(1);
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

  it('lịch sử: đếm số thay đổi đã áp; chỉ lô upload đã áp/hoàn tác có file kết quả', async () => {
    const { service } = setup([
      batch({
        status: 'APPLIED',
        changes: [{ applied: true }, { applied: false }, {}] as never,
        changeCount: 3,
        appliedCount: 1,
      }),
      batch({ id: 'b2' }),
      batch({ id: 'b3', kind: 'REVERT', status: 'APPLIED' }),
    ]);
    const out = await service.history({ page: 1, limit: 20, caseId: null });
    expect(out.items.map((i) => [i.appliedCount, i.hasResultFile])).toEqual([
      [1, true],
      [0, false],
      [0, false],
    ]);
  });

  it('lần ghi trên web: có nguồn WEB, không có file; nháp và lần kiểm tra không vào lịch sử', async () => {
    const { service, qb } = setup([
      batch({ channel: 'WEB', status: 'APPLIED' }),
    ]);
    const out = await service.history({ page: 1, limit: 20, caseId: null });
    expect(out.items[0]).toMatchObject({
      channel: 'WEB',
      hasResultFile: false,
    });
    expect(qb.where).toHaveBeenCalledWith(
      expect.stringContaining(
        "('PREVIEWED', 'DISCARDED')) AND b.kind <> 'EXPORT'",
      ),
    );
  });

  it('không chọn PDV thì không lọc', async () => {
    const { service, qb } = setup();
    await service.history({ page: 1, limit: 20, caseId: null });
    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('require: không có thì 404, không chặn theo chi nhánh; chi tiết kèm lỗi dòng', async () => {
    const { service } = setup();
    const found = await service.require('b1');
    const detail = await service.detail(found);
    expect(detail).toMatchObject({
      changes: [{ id: 'create:3' }],
      errors: [{ rowNumber: 5, message: 'x' }],
    });
    await expect(setup([]).service.require('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
