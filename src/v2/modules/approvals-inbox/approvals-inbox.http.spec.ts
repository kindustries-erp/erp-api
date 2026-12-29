import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ApprovalsInboxService } from './approvals-inbox.service';
import { ApprovalsInboxController } from './controllers/approvals-inbox.controller';

const USER = '11111111-1111-4111-8111-111111111111';
const BRANCH = '22222222-2222-4222-8222-222222222222';

async function boot(authenticated: boolean, facade: object) {
  const moduleRef = await Test.createTestingModule({
    controllers: [ApprovalsInboxController],
    providers: [{ provide: ApprovalsInboxService, useValue: facade }],
  })
    .overrideGuard(JwtAuthGuard)
    .useValue({
      canActivate: (ctx: ExecutionContext) => {
        if (!authenticated) return false;
        ctx.switchToHttp().getRequest().user = { sub: USER };
        return true;
      },
    })
    .compile();
  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();
  return app;
}

describe('GET /api/v2/approvals-inbox', () => {
  const facade = {
    list: jest.fn(async () => ({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
      extraData: { truncatedTypes: [], sourceLimit: 200 },
    })),
    count: jest.fn(async () => ({ total: 0, byType: {}, types: [] })),
  };
  let app: INestApplication;

  afterEach(async () => {
    await app?.close();
    jest.clearAllMocks();
  });

  it('lấy người xem từ token và chi nhánh từ header, ép kiểu tham số', async () => {
    app = await boot(true, facade);

    await request(app.getHttpServer())
      .get('/api/v2/approvals-inbox')
      .set('x-erp-branch-id', BRANCH)
      .query({ page: '2', pageSize: '5', docType: 'JOURNAL_ENTRY' })
      .expect(200);

    expect(facade.list).toHaveBeenCalledWith(
      { userId: USER, branchId: BRANCH },
      { page: 2, pageSize: 5, docType: 'JOURNAL_ENTRY' },
    );
  });

  it('không chọn chi nhánh thì không lọc chi nhánh', async () => {
    app = await boot(true, facade);

    await request(app.getHttpServer())
      .get('/api/v2/approvals-inbox')
      .expect(200);

    expect(facade.list).toHaveBeenCalledWith(
      { userId: USER, branchId: undefined },
      { page: 1, pageSize: 20 },
    );
  });

  it.each([
    [{ docType: 'UNKNOWN' }],
    [{ pageSize: '101' }],
    [{ page: '0' }],
    [{ userId: 'someone-else' }],
  ])('từ chối tham số không hợp lệ %j', async (query) => {
    app = await boot(true, facade);

    await request(app.getHttpServer())
      .get('/api/v2/approvals-inbox')
      .query(query)
      .expect(400);

    expect(facade.list).not.toHaveBeenCalled();
  });

  it('GET /count trả số đếm của người xem', async () => {
    app = await boot(true, facade);

    const res = await request(app.getHttpServer())
      .get('/api/v2/approvals-inbox/count')
      .set('x-erp-branch-id', BRANCH)
      .expect(200);

    expect(res.body).toEqual({ total: 0, byType: {}, types: [] });
    expect(facade.count).toHaveBeenCalledWith({
      userId: USER,
      branchId: BRANCH,
    });
  });

  it('chưa đăng nhập thì bị chặn', async () => {
    app = await boot(false, facade);

    await request(app.getHttpServer())
      .get('/api/v2/approvals-inbox')
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v2/approvals-inbox/count')
      .expect(403);
  });
});
