import { BadRequestException } from '@nestjs/common';
import { GarageProcurementRequestCommandService } from './procurement-request-command.service';
import type { GarageProcurementRequest } from '../entities/procurement-request.entity';

const check = (patch: Partial<GarageProcurementRequest>, files = 1) => {
  const svc = new GarageProcurementRequestCommandService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const header = {
    id: 'r1',
    title: 'Mua lốp',
    requestDate: '2026-12-08',
    neededDate: '2026-12-08',
    ...patch,
  } as GarageProcurementRequest;
  const manager = { count: jest.fn().mockResolvedValue(files) };
  return svc['assertSubmittable'](header, manager as never);
};

describe('GarageProcurementRequestCommandService - luật gửi duyệt', () => {
  it('đủ Nội dung, Ngày cần hàng và có tệp thì qua', async () => {
    await expect(check({})).resolves.toBeUndefined();
  });

  it.each([
    ['thiếu Nội dung', { title: null }, 1],
    ['Nội dung toàn khoảng trắng', { title: '   ' }, 1],
    ['thiếu Ngày cần hàng', { neededDate: null }, 1],
    ['Ngày cần trước ngày đề nghị', { neededDate: '2026-12-07' }, 1],
    ['không có tệp đính kèm', {}, 0],
  ])('%s thì 400', async (_name, patch, files) => {
    await expect(check(patch, files)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
