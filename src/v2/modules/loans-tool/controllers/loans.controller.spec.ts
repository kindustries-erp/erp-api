import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { LoansController } from './loans.controller';
import { LoansService } from '../loans.service';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PersonalScopeGuard } from '@/auth/guards/personal-scope.guard';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit';

describe('LoansController', () => {
  let controller: LoansController;
  let service: any;

  beforeEach(async () => {
    service = {
      findAll: jest.fn().mockResolvedValue({
        items: [],
        pagination: {
          page: 1,
          pageSize: 20,
          total: 0,
          totalPages: 1,
          next: null,
          previous: null,
        },
        summaries: {},
      }),
      findColumnOptions: jest.fn().mockResolvedValue({
        items: [],
        pagination: {
          page: 1,
          pageSize: 20,
          total: 0,
          totalPages: 1,
          next: null,
          previous: null,
        },
      }),
      findOne: jest.fn().mockResolvedValue({ id: 'l1', title: 'Car Loan' }),
      create: jest.fn().mockResolvedValue({ id: 'l1', title: 'Car Loan' }),
      update: jest.fn().mockResolvedValue({ id: 'l1', title: 'Updated' }),
      remove: jest.fn().mockResolvedValue(undefined),
      hardDelete: jest.fn().mockResolvedValue({ id: 'l1' }),
      recordPayment: jest.fn().mockResolvedValue({ id: 'l1' }),
      getCashflowProjection: jest
        .fn()
        .mockResolvedValue({ monthlyProjections: [] }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [LoansController],
      providers: [{ provide: LoansService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PersonalScopeGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<LoansController>(LoansController);
  });

  it('should call findAll and return V2 pagination + summaries', async () => {
    const q = { page: 1, pageSize: 20 };
    const res = await controller.findAll(q, { user: { sub: 'u1' } });
    expect(service.findAll).toHaveBeenCalledWith(q, 'u1');
    expect(res.pagination).toEqual({
      page: 1,
      pageSize: 20,
      total: 0,
      totalPages: 1,
      next: null,
      previous: null,
    });
    expect(res.summaries).toEqual({});
  });

  it('should clamp columnOptions params and forward deleted=only', async () => {
    await controller.columnOptions(
      'lenderName',
      'VCB',
      '0',
      '999',
      '{"status":["ACTIVE"]}',
      'only',
      { user: { sub: 'u1' } },
    );
    expect(service.findColumnOptions).toHaveBeenCalledWith(
      'lenderName',
      'VCB',
      1,
      200,
      '{"status":["ACTIVE"]}',
      'only',
      'u1',
    );
  });

  it('should call hardDelete on permanent delete route', async () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const res = await controller.hardDelete(id, { user: { sub: 'u1' } });
    expect(service.hardDelete).toHaveBeenCalledWith(id, 'u1');
    expect(res).toEqual({ id: 'l1' });
  });

  it('gắn JwtAuthGuard + PersonalScopeGuard, @AuditLog skip=true và không dùng RBAC_PERMISSIONS_KEY', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, LoansController);
    expect(guards).toEqual([JwtAuthGuard, PersonalScopeGuard]);

    const auditMeta = Reflect.getMetadata(AUDIT_LOG_META_KEY, LoansController);
    expect(auditMeta).toEqual({ skip: true });

    const colPerms = Reflect.getMetadata(
      RBAC_PERMISSIONS_KEY,
      LoansController.prototype.columnOptions,
    );
    const purgePerms = Reflect.getMetadata(
      RBAC_PERMISSIONS_KEY,
      LoansController.prototype.hardDelete,
    );
    expect(colPerms).toBeUndefined();
    expect(purgePerms).toBeUndefined();
  });

  it('should call findOne with uuid', async () => {
    const res = await controller.findOne(
      '11111111-1111-1111-1111-111111111111',
      { user: { sub: 'u1' } },
    );
    expect(service.findOne).toHaveBeenCalledWith(
      '11111111-1111-1111-1111-111111111111',
      'u1',
    );
    expect(res.title).toBe('Car Loan');
  });

  it('should call getCashflowProjection', async () => {
    await controller.getCashflowProjection('true', { user: { sub: 'u1' } });
    expect(service.getCashflowProjection).toHaveBeenCalledWith(true, 'u1');
  });
});
