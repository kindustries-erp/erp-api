import { NotFoundException } from '@nestjs/common';

import { ReconciliationQueryService } from './reconciliation-query.service';

const row = { id: 'b1', actorId: 'u1', changes: [{ entityId: 'v2' }] };

function setup() {
  const batches = {
    findOne: jest.fn(async () => null),
    findAndCount: jest.fn(async () => [[row], 21]),
  };
  const users = {
    find: jest.fn(async () => [{ id: 'u1', fullName: '', email: 'a@x.vn' }]),
  };
  const service = new ReconciliationQueryService(
    batches as never,
    users as never,
  );
  return { service, batches };
}

describe('ReconciliationQueryService', () => {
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

  it('lịch sử phân trang, tên người làm rơi về email', async () => {
    const { service, batches } = setup();
    const result = await service.history(['BANK'], 2, 20);
    expect(batches.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 20 }),
    );
    expect(result.items[0]).toMatchObject({
      actorName: 'a@x.vn',
      changeCount: 1,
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
