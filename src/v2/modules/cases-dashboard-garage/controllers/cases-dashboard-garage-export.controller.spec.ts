import { BadRequestException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';
import { CasesDashboardGarageModule } from '../cases-dashboard-garage.module';
import { CasesDashboardGarageExportController } from './cases-dashboard-garage-export.controller';

const proto = CasesDashboardGarageExportController.prototype;
const meta = (key: string, target: object): unknown =>
  Reflect.getMetadata(key, target);
const REQ = { user: { sub: 'u1' } };

function setup() {
  const runner = {
    listHistoryForUser: jest.fn(),
    getReadyFile: jest
      .fn()
      .mockReturnValue({ buffer: Buffer.from('x'), fileName: 'a.xlsx' }),
  };
  const jobs = { runner, start: jest.fn() };
  return {
    jobs,
    runner,
    controller: new CasesDashboardGarageExportController(jobs as never),
  };
}

describe('CasesDashboardGarageExportController', () => {
  it('đường dẫn gốc khớp client xuất nền của web', () => {
    expect(meta(PATH_METADATA, CasesDashboardGarageExportController)).toBe(
      'api/v2/cases-dashboard-garage/export/period',
    );
  });

  it.each([
    ['start', RequestMethod.POST, 'background'],
    ['history', RequestMethod.GET, 'background/history'],
    ['download', RequestMethod.GET, 'background/:jobId/download'],
    ['progress', RequestMethod.GET, 'progress'],
  ] as const)('%s: route và quyền đọc GARAGE', (name, method, path) => {
    expect(meta(METHOD_METADATA, proto[name])).toBe(method);
    expect(meta(PATH_METADATA, proto[name])).toBe(path);
    expect(meta(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
      { resource: ErpResource.GARAGE, action: ErpAction.READ },
    ]);
  });

  it('lệnh xuất ghi audit', () => {
    expect(meta(AUDIT_LOG_META_KEY, proto.start)).toEqual({
      module: 'cases-dashboard-garage',
      actionType: 'EXPORT_EXCEL',
      entityType: 'GARAGE_PERIOD_REPORT',
    });
  });

  it('chuyển chi nhánh ERP, user, phân trang xuống job', () => {
    const t = setup();
    const dto = { from: '2026-11-01', reportSections: ['pnl' as const] };
    t.controller.start(dto, 'B1', REQ);
    t.controller.history(REQ, '2', '5');
    expect(t.jobs.start).toHaveBeenCalledWith('B1', dto, 'u1');
    expect(t.runner.listHistoryForUser).toHaveBeenCalledWith('u1', 2, 5);
  });

  it('tải file theo đúng người dùng', () => {
    const t = setup();
    const res = { setHeader: jest.fn(), send: jest.fn() };
    t.controller.download('j1', REQ, res as never);
    expect(t.runner.getReadyFile).toHaveBeenCalledWith('j1', 'u1');
    expect(res.send).toHaveBeenCalledWith(Buffer.from('x'));
  });

  it('thiếu user trong token thì từ chối', () => {
    const t = setup();
    expect(() => t.controller.history({})).toThrow(BadRequestException);
    expect(() => t.controller.progress({})).toThrow(BadRequestException);
  });

  it('đã đăng ký trong module', () => {
    const list = meta('controllers', CasesDashboardGarageModule) as unknown[];
    expect(list).toContain(CasesDashboardGarageExportController);
  });
});
