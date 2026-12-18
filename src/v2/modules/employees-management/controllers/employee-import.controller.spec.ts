import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { applyGlobalPrefix } from '@/common/config/global-prefix.config';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { EmployeeImportService } from '../import/employee-import.service';
import { EmployeeImportController } from './employee-import.controller';

const PREVIEW = {
  dryRun: true,
  totalRows: 1,
  validCount: 1,
  errorCount: 0,
  warningCount: 0,
  rows: [
    {
      rowNumber: 2,
      data: { fullName: 'A', nationalId: '001090000001', employeeCode: null },
      invalid: { birthDate: 'raw' },
    },
  ],
  errors: [],
  warnings: [],
  summary: { toCreate: 1, toUpdate: 0 },
};

describe('EmployeeImportController', () => {
  let app: INestApplication;
  const service = {
    run: jest.fn(),
    buildEmployeeTemplate: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [EmployeeImportController],
      providers: [{ provide: EmployeeImportService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(CoreRbacGuard)
      .useValue({ canActivate: () => true })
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

  beforeEach(() => jest.clearAllMocks());

  it('dryRun=true: gọi run với dryRun, trả preview đã che CCCD và bỏ invalid', async () => {
    service.run.mockResolvedValue(PREVIEW);
    const res = await request(app.getHttpServer())
      .post('/api/v2/employees/import?dryRun=true')
      .attach('file', Buffer.from('x'), 'nhan-su.xlsx')
      .expect(200);
    expect(service.run).toHaveBeenCalledWith(
      expect.objectContaining({ originalname: 'nhan-su.xlsx' }),
      { dryRun: true, ctx: {}, overrides: undefined },
    );
    expect(res.body.rows[0].nationalIdMasked).toBe('********0001');
    expect(JSON.stringify(res.body)).not.toContain('001090000001');
    expect(JSON.stringify(res.body)).not.toContain('"raw"');
  });

  it('chạy thật: trả kết quả kèm preview', async () => {
    service.run.mockResolvedValue({
      preview: { ...PREVIEW, dryRun: false },
      result: { created: 1, updated: 0 },
    });
    const res = await request(app.getHttpServer())
      .post('/api/v2/employees/import')
      .attach('file', Buffer.from('x'), 'nhan-su.csv')
      .expect(200);
    expect(service.run.mock.calls[0][1]).toEqual({
      dryRun: false,
      ctx: {},
      overrides: undefined,
    });
    expect(res.body).toMatchObject({
      dryRun: false,
      result: { created: 1, updated: 0 },
    });
  });

  it('thiếu file hoặc sai loại file → 400, không gọi service', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/employees/import')
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v2/employees/import')
      .attach('file', Buffer.from('%PDF'), 'a.pdf')
      .expect(400);
    expect(service.run).not.toHaveBeenCalled();
  });

  it('query lạ bị chặn (whitelist)', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/employees/import?foo=1')
      .attach('file', Buffer.from('x'), 'a.xlsx')
      .expect(400);
  });

  it('tải template trả file xlsx', async () => {
    service.buildEmployeeTemplate.mockResolvedValue(Buffer.from('xlsx-bytes'));
    const res = await request(app.getHttpServer())
      .get('/api/v2/employees/import/template')
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(
      'Mau_import_nhan_vien.xlsx',
    );
  });

  it('quyền: template cần READ; import cần CREATE và UPDATE', () => {
    const proto = EmployeeImportController.prototype;
    const perms = (name: keyof EmployeeImportController) =>
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name]) as unknown[];
    expect(perms('downloadTemplate')).toEqual([
      { resource: ErpResource.EMPLOYEES, action: ErpAction.READ },
    ]);
    expect(perms('import')).toEqual([
      { resource: ErpResource.EMPLOYEES, action: ErpAction.CREATE },
      { resource: ErpResource.EMPLOYEES, action: ErpAction.UPDATE },
    ]);
  });

  it('overrides hợp lệ được đọc và truyền xuống service', async () => {
    service.run.mockResolvedValue(PREVIEW);
    await request(app.getHttpServer())
      .post('/api/v2/employees/import?dryRun=true')
      .field(
        'overrides',
        JSON.stringify({
          cells: { '131': { nationalId: '001090000009' } },
          skipRows: [49],
        }),
      )
      .attach('file', Buffer.from('x'), 'nhan-su.xlsx')
      .expect(200);
    expect(service.run.mock.calls[0][1].overrides).toEqual({
      cells: { 131: { nationalId: '001090000009' } },
      skipRows: [49],
    });
  });

  it('overrides sai (JSON hỏng, cột lạ) hoặc field lạ → 400, không gọi service', async () => {
    for (const overrides of [
      '{bad',
      JSON.stringify({ cells: { 2: { hack: 'x' } } }),
    ]) {
      await request(app.getHttpServer())
        .post('/api/v2/employees/import?dryRun=true')
        .field('overrides', overrides)
        .attach('file', Buffer.from('x'), 'a.xlsx')
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/api/v2/employees/import?dryRun=true')
      .field('other', 'x')
      .attach('file', Buffer.from('x'), 'a.xlsx')
      .expect(400);
    expect(service.run).not.toHaveBeenCalled();
  });
});
