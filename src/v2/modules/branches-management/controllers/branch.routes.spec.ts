import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { applyGlobalPrefix } from '@/common/config/global-prefix.config';
import { ErpAction, RbacAccessService } from '@/v2/core/platform/rbac';
import { BranchesManagementService } from '../branches-management.service';
import { BranchExternalLinkService } from '../services/branch-external-link.service';
import { BranchController } from './branch.controller';

describe('BranchController HTTP routes', () => {
  let app: INestApplication;
  let allowed = true;
  const row = {
    id: 'id-1',
    code: 'HN',
    name: 'Ha Noi',
    address: null,
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const service = {
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    setGarageDefault: jest.fn(),
    findUnits: jest.fn(),
    assignUnit: jest.fn(),
  };
  const rbac = { getUserPermissions: jest.fn() };

  const links = { findByBranch: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BranchController],
      providers: [
        { provide: BranchesManagementService, useValue: service },
        { provide: BranchExternalLinkService, useValue: links },
        { provide: RbacAccessService, useValue: rbac },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          if (!allowed) throw new UnauthorizedException();
          context.switchToHttp().getRequest().user = { sub: 'u1' };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    applyGlobalPrefix(app);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    allowed = true;
    jest.clearAllMocks();
    rbac.getUserPermissions.mockResolvedValue([
      { resource: 'accounting_configs', action: ErpAction.UPDATE },
    ]);
    service.findAll.mockResolvedValue({
      items: [row],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    service.create.mockResolvedValue({
      data: row,
      message: 'Branch created successfully',
    });
    service.update.mockResolvedValue({
      data: null,
      message: 'Branch updated successfully',
    });
    service.remove.mockResolvedValue({
      message: 'Branch deleted successfully',
    });
  });

  it('keeps list path and validated pagination DTO', async () => {
    await request(app.getHttpServer())
      .get('/api/v2/branches?page=2&pageSize=5&sort=code')
      .expect(200, {
        items: [row],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      });
    expect(service.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 2,
        pageSize: 5,
        sort: 'code',
      }),
      undefined,
    );
    // Trang đang khóa một chi nhánh: danh sách chỉ còn chi nhánh đó.
    await request(app.getHttpServer())
      .get('/api/v2/branches')
      .set('x-erp-branch-id', 'b-dt')
      .set('x-erp-branch-strict', '1')
      .expect(200);
    expect(service.findAll).toHaveBeenLastCalledWith(expect.anything(), 'b-dt');
    await request(app.getHttpServer())
      .get('/api/v2/branches?page=0')
      .expect(400);
    await request(app.getHttpServer()).get('/api/v1/branches').expect(404);
    await request(app.getHttpServer()).get('/api/v2/branches/id-1').expect(404);
    await request(app.getHttpServer())
      .get('/api/v2/branches/column-options')
      .expect(404);
  });

  it('serves external links of a branch under /:id/external-links', async () => {
    links.findByBranch.mockResolvedValue([
      { source: 'KGARA', externalId: 'ext-1', accountKey: 'MAIN' },
    ]);
    await request(app.getHttpServer())
      .get('/api/v2/branches/id-1/external-links')
      .expect(200, {
        items: [{ source: 'KGARA', externalId: 'ext-1', accountKey: 'MAIN' }],
      });
    expect(links.findByBranch).toHaveBeenCalledWith('id-1');
  });

  it('accepts unknown body keys on POST and PATCH but drops them before the facade', async () => {
    const body = {
      code: 'HN',
      name: 'Ha Noi',
      is_active: false,
      branchNo: '04',
      address: 'ignored',
      extra: 1,
    };
    const accepted = {
      code: 'HN',
      name: 'Ha Noi',
      is_active: false,
      branchNo: '04',
    };
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send(body)
      .expect(201, { data: row, message: 'Branch created successfully' });
    await request(app.getHttpServer())
      .patch('/api/v2/branches/not-a-uuid')
      .send(body)
      .expect(200, { data: null, message: 'Branch updated successfully' });
    expect(service.create).toHaveBeenCalledWith(accepted);
    expect(service.update).toHaveBeenCalledWith('not-a-uuid', accepted);
  });

  it('accepts the exact UI payload shape and an empty PATCH body', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send({ code: 'HN', name: 'Ha Noi', branchNo: '04' })
      .expect(201);
    await request(app.getHttpServer())
      .patch('/api/v2/branches/id-1')
      .send({})
      .expect(200);
    expect(service.create).toHaveBeenLastCalledWith({
      code: 'HN',
      name: 'Ha Noi',
      branchNo: '04',
    });
    expect(service.update).toHaveBeenLastCalledWith('id-1', {});
  });

  it('rejects wrong-typed or missing fields with 400 before reaching the facade', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send({ code: 'HN' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send({ code: 'HN', name: 'Ha Noi', branchNo: '04', is_active: 'abc' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send({ code: 'HN', name: 'Ha Noi' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send({ code: 'x'.repeat(101), name: 'Ha Noi' })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/api/v2/branches/id-1')
      .send({ name: null })
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
    expect(service.update).not.toHaveBeenCalled();
  });

  describe('PUT garage-default', () => {
    const url = '/api/v2/branches/garage-default';
    const branchId = '7b0c9f0e-1111-4222-8333-444455556666';

    it('đổi được khi có quyền sửa cấu hình kế toán', async () => {
      rbac.getUserPermissions.mockResolvedValue([
        { resource: 'accounting_configs', action: ErpAction.UPDATE },
      ]);
      service.setGarageDefault.mockResolvedValue({ id: branchId, name: 'LVL' });
      await request(app.getHttpServer())
        .put(url)
        .send({ branchId })
        .expect(200, { id: branchId, name: 'LVL' });
      expect(service.setGarageDefault).toHaveBeenCalledWith(branchId, 'u1');
      expect(rbac.getUserPermissions).toHaveBeenCalledWith('u1');
    });

    it('403 khi thiếu quyền, 400 khi branchId không phải UUID', async () => {
      rbac.getUserPermissions.mockResolvedValue([]);
      await request(app.getHttpServer())
        .put(url)
        .send({ branchId })
        .expect(403);
      rbac.getUserPermissions.mockResolvedValue([
        { resource: 'accounting_configs', action: ErpAction.UPDATE },
      ]);
      await request(app.getHttpServer())
        .put(url)
        .send({ branchId: 'PQ' })
        .expect(400);
      expect(service.setGarageDefault).not.toHaveBeenCalled();
    });
  });

  describe('units', () => {
    const url = '/api/v2/branches/units';
    const branchId = '7b0c9f0e-1111-4222-8333-444455556666';

    it('ai đăng nhập cũng đọc được, vì menu cần', async () => {
      rbac.getUserPermissions.mockResolvedValue([]);
      service.findUnits.mockResolvedValue({ items: [] });
      await request(app.getHttpServer()).get(url).expect(200, { items: [] });
    });

    it('đổi chi nhánh của nhóm; nhóm lạ hoặc id sai thì 400', async () => {
      service.assignUnit.mockResolvedValue({ unitKey: 'dao-tri', branchId });
      await request(app.getHttpServer())
        .put(`${url}/dao-tri`)
        .send({ branchId })
        .expect(200);
      expect(service.assignUnit).toHaveBeenCalledWith(
        'dao-tri',
        branchId,
        'u1',
      );
      await request(app.getHttpServer())
        .put(`${url}/khac`)
        .send({ branchId })
        .expect(400);
      await request(app.getHttpServer())
        .put(`${url}/garage`)
        .send({ branchId: 'PQ' })
        .expect(400);
      expect(service.assignUnit).toHaveBeenCalledTimes(1);
    });
  });

  it('thiếu quyền cấu hình kế toán thì không ghi được chi nhánh hay nhóm', async () => {
    rbac.getUserPermissions.mockResolvedValue([
      { resource: 'accounting_configs', action: ErpAction.READ },
    ]);
    const http = request(app.getHttpServer());
    const body = { code: 'HN', name: 'Ha Noi', branchNo: '04' };
    await http.post('/api/v2/branches').send(body).expect(403);
    await http.patch('/api/v2/branches/id-1').send(body).expect(403);
    await http.delete('/api/v2/branches/id-1').expect(403);
    await http
      .put('/api/v2/branches/units/garage')
      .send({ branchId: '7b0c9f0e-1111-4222-8333-444455556666' })
      .expect(403);
    for (const fn of ['create', 'update', 'remove', 'assignUnit'] as const)
      expect(service[fn]).not.toHaveBeenCalled();
    await http.get('/api/v2/branches').expect(200);
  });

  it('keeps hard DELETE and JWT protection on every route', async () => {
    await request(app.getHttpServer())
      .delete('/api/v2/branches/not-a-uuid')
      .expect(200, { message: 'Branch deleted successfully' });
    allowed = false;
    await request(app.getHttpServer()).get('/api/v2/branches').expect(401);
    await request(app.getHttpServer())
      .post('/api/v2/branches')
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .patch('/api/v2/branches/id-1')
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .delete('/api/v2/branches/id-1')
      .expect(401);
  });
});
