import { BadRequestException, ConflictException } from '@nestjs/common';
import { QueryFailedError, Repository } from 'typeorm';
import { EmployeeManagement } from '../entities/employee-management.entity';
import { EmployeeCommandService } from './employee-command.service';

type Existing = { id: string } | null;

function build(existing: Existing = null) {
  const qb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(existing),
    // Mã đã có (kể cả xóa mềm và mã test khác dạng): mã kế tiếp là NV-008
    getRawMany: jest
      .fn()
      .mockResolvedValue([{ code: 'NV-007' }, { code: 'E2E1796119240634' }]),
  };
  const lockQuery = jest.fn().mockResolvedValue([]);
  const repo: Record<string, unknown> & {
    create: jest.Mock;
    save: jest.Mock;
  } = {
    createQueryBuilder: jest.fn(() => qb),
    create: jest.fn((v: object) => ({ ...v })),
    save: jest.fn((v: EmployeeManagement) => Promise.resolve(v)),
    // Chi nhánh đang tồn tại: b1, b2
    manager: {
      query: jest.fn((sql: string, [ids]: [string[] | string]) => {
        // Ngân hàng đang hoạt động: bank-ok
        if (sql.includes('banks_management')) {
          return Promise.resolve(ids === 'bank-ok' ? [{}] : []);
        }
        return Promise.resolve(
          (ids as string[])
            .filter((id) => ['b1', 'b2'].includes(id))
            .map((id) => ({ id, code: id, name: id })),
        );
      }),
    },
  };
  const txManager = { query: lockQuery, getRepository: () => repo };
  (repo.manager as Record<string, unknown>).transaction = jest.fn(
    (cb: (m: typeof txManager) => unknown) => cb(txManager),
  );
  const service = new EmployeeCommandService(
    repo as unknown as Repository<EmployeeManagement>,
  );
  return { service, repo, qb, lockQuery };
}

const dbError = (code: string) =>
  new QueryFailedError('INSERT', [], { code } as never);

const entity = (over: Partial<EmployeeManagement> = {}) =>
  ({
    id: 'e1',
    status: 'ACTIVE',
    extraData: { a: 1 },
    birthDate: null,
    startDate: null,
    leaveDate: null,
    isDeleted: false,
    ...over,
  }) as EmployeeManagement;

describe('EmployeeCommandService', () => {
  it('create tự cấp mã kế tiếp trong transaction có khóa, bỏ qua mã client gửi', async () => {
    const { service, lockQuery } = build();
    const saved = await service.create({
      fullName: 'A',
      employeeCode: 'HACK-1',
    } as never);
    expect(lockQuery).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['employees_management_import'],
    );
    expect(saved.employeeCode).toBe('NV-008');
  });

  it('assertNationalIdAvailable trả 409 khi CCCD đã thuộc nhân viên khác', async () => {
    const { service } = build({ id: 'other' });
    await expect(
      service.assertNationalIdAvailable('001234567890'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('create đổi ISO thành Date, extraData mặc định {} và không ghi userId', async () => {
    const { service, repo } = build();
    await service.create({
      fullName: 'A',
      employeeCode: 'NV-001',
      birthDate: '1990-04-30T17:00:00.000Z',
      userId: 'hack',
    } as never);
    const created = repo.create.mock.calls[0][0] as Record<string, unknown>;
    expect(created.birthDate).toEqual(new Date('1990-04-30T17:00:00.000Z'));
    expect(created.extraData).toEqual({});
    expect(created.isDeleted).toBe(false);
    expect(created).not.toHaveProperty('userId');
  });

  it('create chặn ngày sinh ở tương lai (400)', async () => {
    const { service, repo } = build();
    await expect(
      service.create({
        fullName: 'A',
        birthDate: '2999-01-01T00:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('update so ngày nghỉ với ngày vào làm đã có trong entity', async () => {
    const { service } = build();
    const current = entity({ startDate: new Date('2026-05-01T00:00:00.000Z') });
    await expect(
      service.update(current, { leaveDate: '2026-04-01T00:00:00.000Z' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('update merge extraData cấp 1 và thay danh sách chi nhánh (bỏ trùng)', async () => {
    const { service } = build();
    const current = entity({ branchIds: ['b1'] });
    const saved = await service.update(current, {
      branchIds: ['b1', 'b2', 'b2'],
      extraData: { b: 2 },
    });
    expect(saved.extraData).toEqual({ a: 1, b: 2 });
    expect(saved.branchIds).toEqual(['b1', 'b2']);
    const cleared = await service.update(entity({ branchIds: ['b1'] }), {
      branchIds: [],
    });
    expect(cleared.branchIds).toEqual([]);
  });

  it('chi nhánh không tồn tại (cột mảng không có FK) → 400, không lưu', async () => {
    const { service, repo } = build();
    await expect(
      service.create({ fullName: 'A', branchIds: ['b1', 'x'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(entity(), { branchIds: ['zz'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('setStatus INACTIVE đặt ngày nghỉ việc nếu chưa có, ACTIVE xóa ngày nghỉ', async () => {
    const { service } = build();
    const now = new Date('2026-11-15T00:00:00.000Z');
    const inactive = await service.setStatus(entity(), 'INACTIVE', now);
    expect(inactive.leaveDate).toEqual(now);
    const keep = await service.setStatus(
      entity({ leaveDate: new Date('2026-10-01T00:00:00.000Z') }),
      'INACTIVE',
      now,
    );
    expect(keep.leaveDate).toEqual(new Date('2026-10-01T00:00:00.000Z'));
    const active = await service.setStatus(
      entity({ status: 'INACTIVE', leaveDate: now }),
      'ACTIVE',
    );
    expect(active.leaveDate).toBeNull();
  });

  it('softDelete chỉ bật isDeleted', async () => {
    const { service } = build();
    expect((await service.softDelete(entity())).isDeleted).toBe(true);
  });

  it('vi phạm unique khi đua ghi trả 409, lỗi khác giữ nguyên', async () => {
    const { service, repo } = build();
    repo.save.mockRejectedValueOnce(dbError('23505'));
    await expect(service.softDelete(entity())).rejects.toBeInstanceOf(
      ConflictException,
    );
    const boom = new Error('boom');
    repo.save.mockRejectedValueOnce(boom);
    await expect(service.softDelete(entity())).rejects.toBe(boom);
  });

  it('update cho phép xóa ngày vào làm rồi đặt ngày nghỉ (so với giá trị sau khi áp dụng)', async () => {
    const { service } = build();
    const current = entity({ startDate: new Date('2026-05-01T00:00:00.000Z') });
    const saved = await service.update(current, {
      startDate: null,
      leaveDate: '2026-04-01T00:00:00.000Z',
    });
    expect(saved.startDate).toBeNull();
    expect(saved.leaveDate).toEqual(new Date('2026-04-01T00:00:00.000Z'));
  });

  describe('tài khoản ngân hàng nhận lương', () => {
    it('tạo: chuẩn hóa số và tên chủ tài khoản, kiểm ngân hàng đang hoạt động', async () => {
      const { service } = build();
      const saved = await service.create({
        fullName: 'A',
        bankId: 'bank-ok',
        bankAccountNumber: '0071 000.123-456',
        bankAccountName: 'Nguyễn Văn Đức',
      });
      expect(saved).toMatchObject({
        bankId: 'bank-ok',
        bankAccountNumber: '0071000123456',
        bankAccountName: 'NGUYEN VAN DUC',
      });
    });

    it('thiếu ngân hàng hoặc số tài khoản, hay ngân hàng ngừng hoạt động → 400, không lưu', async () => {
      const { service, repo } = build();
      await expect(
        service.create({ fullName: 'A', bankAccountNumber: '0071000' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.create({ fullName: 'A', bankId: 'bank-ok' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.create({
          fullName: 'A',
          bankId: 'bank-off',
          bankAccountNumber: '0071000',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('cập nhật: xét theo giá trị sau khi áp dụng (đổi số giữ ngân hàng cũ; xóa cả hai được)', async () => {
      const { service } = build();
      const current = entity({ bankId: 'bank-ok', bankAccountNumber: '1111' });
      const saved = await service.update(current, {
        bankAccountNumber: '2222',
      });
      expect(saved.bankAccountNumber).toBe('2222');
      const cleared = await service.update(
        entity({ bankId: 'bank-ok', bankAccountNumber: '1111' }),
        { bankId: null, bankAccountNumber: null },
      );
      expect(cleared).toMatchObject({ bankId: null, bankAccountNumber: null });
      await expect(
        service.update(
          entity({ bankId: 'bank-ok', bankAccountNumber: '1111' }),
          {
            bankAccountNumber: null,
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lỗi FK khi ngân hàng vừa bị xóa → 400', async () => {
      const { service, repo } = build();
      repo.save.mockRejectedValueOnce(dbError('23503'));
      await expect(service.softDelete(entity())).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});
