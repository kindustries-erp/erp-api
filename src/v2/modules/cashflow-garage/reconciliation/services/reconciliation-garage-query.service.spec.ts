import { BadRequestException, NotFoundException } from '@nestjs/common';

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
    find: jest.fn().mockResolvedValue(rows),
    createQueryBuilder: () => qb,
  };
  const users = {
    find: jest.fn().mockResolvedValue([{ id: 'u1', fullName: 'Kế toán A' }]),
  };
  const service = new ReconciliationGarageQueryService(
    batches as never,
    users as never,
  );
  return { service, qb, batches };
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

  describe('so sánh hai lần ghi', () => {
    const at = (day: number, over: Partial<ReconciliationBatchGarage>) =>
      batch({
        status: 'APPLIED',
        appliedAt: new Date(Date.UTC(2026, 11, day)),
        changes: [],
        ...over,
      });
    const first = at(1, { id: 'l1', caseIds: ['c1'] });
    const last = at(9, { id: 'l9', caseIds: ['c1', 'c2'] });

    it('xếp lần cũ trước, cộng dồn lần ở giữa cùng phiếu, bỏ lần khác phiếu', async () => {
      const { service } = setup([
        first,
        at(3, { id: 'l3', caseIds: ['c2'] }),
        at(4, { id: 'l4', caseIds: ['khac'] }),
        last,
      ]);
      const out = await service.compare(last, first);
      expect(out.from.id).toBe('l1');
      expect(out.to.id).toBe('l9');
      expect(out.batches.map((b) => b.id)).toEqual(['l1', 'l3', 'l9']);
    });

    it('không chọn lần cũ: lấy lần liền trước có chung phiếu; không có thì 404', async () => {
      const { service, batches } = setup([
        at(4, { id: 'l4', caseIds: ['khac'] }),
        first,
      ]);
      batches.findOne.mockResolvedValue(first);
      const out = await service.compare(last, null);
      expect(batches.findOne).toHaveBeenCalledWith({ where: { id: 'l1' } });
      expect(out.from.id).toBe('l1');
      batches.find.mockResolvedValue([]);
      await expect(service.compare(last, null)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('cùng một lần, lần chưa ghi, không chung phiếu: 400', async () => {
      const { service } = setup([]);
      const rejected = [
        [first, first],
        [first, at(2, { id: 'l2', appliedAt: null })],
        [first, at(2, { id: 'l2', caseIds: ['khac'] })],
      ];
      for (const [a, b] of rejected) {
        await expect(service.compare(a, b)).rejects.toThrow(
          BadRequestException,
        );
      }
    });
  });
});
