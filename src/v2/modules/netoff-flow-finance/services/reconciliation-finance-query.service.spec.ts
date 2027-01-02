import { NotFoundException } from '@nestjs/common';

import { ReconciliationFinanceQueryService } from './reconciliation-finance-query.service';

const row = {
  id: 'b1',
  kind: 'UPLOAD',
  status: 'APPLIED',
  actorId: 'u1',
  changes: [{ entityId: 'v2' }],
  changeCount: 1,
  appliedCount: 1,
};

function setup() {
  const qb = {
    alias: 'b',
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn(async () => [[row], 21]),
  };
  const batches = {
    findOne: jest.fn(async () => null),
    createQueryBuilder: () => qb,
  };
  const users = {
    find: jest.fn(async () => [{ id: 'u1', fullName: '', email: 'a@x.vn' }]),
  };
  const service = new ReconciliationFinanceQueryService(
    batches as never,
    users as never,
  );
  return { service, qb };
}

describe('ReconciliationFinanceQueryService', () => {
  it('lô không tồn tại thì 404', async () => {
    await expect(setup().service.require('x')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('lấy id dòng tiền của lô tải xuống và lô upload', () => {
    const { service } = setup();
    expect(
      service.entityIds({
        kind: 'EXPORT',
        snapshot: { entities: { v1: {} } },
      } as never),
    ).toEqual(['v1']);
    expect(
      service.entityIds({
        kind: 'UPLOAD',
        snapshot: { rows: [{ entityId: 'v1' }, { entityId: 'v2' }] },
        changes: [{ entityId: 'v2' }],
      } as never),
    ).toEqual(['v1', 'v2']);
  });

  it('lịch sử lọc nguồn, phân trang, không đọc changes; tên người làm rơi về email', async () => {
    const { service, qb } = setup();
    const result = await service.history(['BANK'], 2, 20);
    expect(qb.where).toHaveBeenCalledWith('b.sourceType IN (:...sourceTypes)', {
      sourceTypes: ['BANK'],
    });
    expect(qb.skip).toHaveBeenCalledWith(20);
    expect(qb.take).toHaveBeenCalledWith(20);
    const columns = qb.select.mock.calls[0][0] as string[];
    expect(columns).toEqual(
      expect.arrayContaining(['b.changeCount', 'b.sourceType', 'b.dateTo']),
    );
    expect(columns).not.toContain('b.changes');
    expect(result.items[0]).toMatchObject({
      actorName: 'a@x.vn',
      changeCount: 1,
      appliedCount: 1,
      hasResultFile: true,
    });
    expect(result.pagination.totalPages).toBe(2);
  });

  it('chi tiết lô kèm thay đổi và lỗi đã lưu', async () => {
    const detail = await setup().service.detail({
      ...row,
      snapshot: { errors: [{ rowNumber: 2, message: 'm' }] },
    } as never);
    expect(detail.errors).toHaveLength(1);
    expect(detail.changes).toEqual(row.changes);
  });
});
