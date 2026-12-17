import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager, Repository } from 'typeorm';

import { CustomerCareOptOutGarage } from '../entities/customer-care-opt-out-garage.entity';
import { CareOptOutService } from './care-opt-out.service';

type Row = Partial<CustomerCareOptOutGarage>;

function makeManager(existing: Row | null) {
  const saved: Row[] = [];
  const updateQb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 2 }),
  };
  const repo = {
    findOne: jest.fn().mockResolvedValue(existing),
    create: jest.fn((v: Row) => v),
    save: jest.fn(async (v: Row) => {
      const row = { id: 'new1', ...v };
      saved.push(row);
      return row;
    }),
    exists: jest.fn(),
  };
  const manager = {
    getRepository: jest.fn(() => repo),
    createQueryBuilder: jest.fn(() => updateQb),
  } as unknown as EntityManager;
  return { manager, repo, saved, updateQb };
}

function makeService(opts: { optedOut?: boolean; row?: Row | null } = {}) {
  const tx = makeManager(null);
  const repo = {
    exists: jest.fn().mockResolvedValue(opts.optedOut ?? false),
    findOne: jest.fn().mockResolvedValue(opts.row ?? null),
    save: jest.fn(async (v: Row) => v),
    manager: {
      transaction: jest.fn((cb: (m: EntityManager) => unknown) =>
        cb(tx.manager),
      ),
    },
  } as unknown as Repository<CustomerCareOptOutGarage>;
  return { service: new CareOptOutService(repo), repo, tx };
}

describe('CareOptOutService', () => {
  describe('createByStaff', () => {
    it('bật cờ cho SĐT đã chuẩn hóa, nguồn STAFF, hủy tin đang chờ', async () => {
      const { service, tx } = makeService();
      const row = await service.createByStaff(
        { phone: '0901234567', reason: 'Khách xin dừng' },
        'u1',
      );
      expect(row).toMatchObject({
        phone: '84901234567',
        source: 'STAFF',
        reason: 'Khách xin dừng',
        createdBy: 'u1',
      });
      expect(tx.updateQb.set).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'SKIPPED_OPT_OUT' }),
      );
      expect(tx.updateQb.where).toHaveBeenCalledWith(expect.any(String), {
        phone: '84901234567',
        status: 'PENDING',
      });
    });

    it('SĐT sai: 400; đã có cờ hiệu lực: 409', async () => {
      await expect(
        makeService().service.createByStaff({ phone: 'abc' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        makeService({ optedOut: true }).service.createByStaff({
          phone: '0901234567',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('flagPhone', () => {
    it('đã có cờ hiệu lực: trả cờ cũ, không tạo mới, vẫn hủy tin đang chờ', async () => {
      const existing = { id: 'o1', phone: '84901234567', source: 'STAFF' };
      const { manager, repo, updateQb } = makeManager(existing as Row);
      const service = makeService().service;
      const row = await service.flagPhone(manager, {
        phone: '84901234567',
        source: 'ZALO_WITHDRAW',
      });
      expect(row).toBe(existing);
      expect(repo.save).not.toHaveBeenCalled();
      expect(updateQb.execute).toHaveBeenCalled();
    });
  });

  describe('flagZaloUser', () => {
    it('chưa có cờ theo user_id: tạo cờ ZALO_WITHDRAW không có SĐT', async () => {
      const { manager, saved } = makeManager(null);
      await makeService().service.flagZaloUser(manager, 'zu1');
      expect(saved[0]).toMatchObject({
        zaloUserId: 'zu1',
        source: 'ZALO_WITHDRAW',
      });
      expect(saved[0].phone).toBeUndefined();
    });
  });

  describe('revoke', () => {
    it('gỡ cờ: giữ dòng, ghi người gỡ và nối lý do', async () => {
      const { service, repo } = makeService({
        row: {
          id: 'o1',
          source: 'STAFF',
          reason: 'Khách xin dừng',
          revokedAt: null,
        },
      });
      const row = await service.revoke(
        'o1',
        { reason: 'Khách đồng ý lại' },
        'u2',
      );
      expect(row.revokedAt).toBeInstanceOf(Date);
      expect(row).toMatchObject({
        revokedBy: 'u2',
        reason: 'Khách xin dừng | Gỡ: Khách đồng ý lại',
      });
      expect(repo.save).toHaveBeenCalled();
    });

    it('không có cờ: 404; cờ đã gỡ: 400', async () => {
      await expect(
        makeService().service.revoke('x', {}),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        makeService({
          row: { id: 'o1', source: 'STAFF', revokedAt: new Date() },
        }).service.revoke('o1', {}),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('khách rút đồng ý trên Zalo: bắt buộc ghi lý do khi gỡ', async () => {
      const { service, repo } = makeService({
        row: { id: 'o1', source: 'ZALO_WITHDRAW', revokedAt: null },
      });
      await expect(
        service.revoke('o1', { reason: '  ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });
  });
});
