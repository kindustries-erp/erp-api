import { BadRequestException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageModule } from '../cases-garage.module';
import { CasesGarageController } from './cases-garage.controller';
import { CasesGarageExportController } from './cases-garage-export.controller';

const proto = CasesGarageExportController.prototype;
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
    controller: new CasesGarageExportController(jobs as never),
  };
}

describe('CasesGarageExportController', () => {
  it('đường dẫn gốc khớp client xuất nền của web', () => {
    expect(meta(PATH_METADATA, CasesGarageExportController)).toBe(
      'api/v2/cases-garage/export/excel',
    );
  });

  it.each([
    ['start', RequestMethod.POST, 'background'],
    ['history', RequestMethod.GET, 'background/history'],
    ['download', RequestMethod.GET, 'background/:jobId/download'],
    ['progress', RequestMethod.GET, 'progress'],
  ] as const)('%s: route và quyền đọc', (name, method, path) => {
    expect(meta(METHOD_METADATA, proto[name])).toBe(method);
    expect(meta(PATH_METADATA, proto[name])).toBe(path);
    expect(meta(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
      { resource: ErpResource.GARAGE, action: ErpAction.READ },
    ]);
  });

  it('lệnh xuất ghi audit', () => {
    expect(meta(AUDIT_LOG_META_KEY, proto.start)).toEqual({
      module: 'cases-garage',
      actionType: 'EXPORT_EXCEL',
      entityType: 'GARAGE_CASE',
    });
  });

  it('chuyển chi nhánh, user, phân trang xuống job', () => {
    const t = setup();
    const dto = { mode: 'by-current-filter' as const };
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
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="a.xlsx"',
    );
    expect(res.send).toHaveBeenCalledWith(Buffer.from('x'));
  });

  it('thiếu user trong token thì từ chối', () => {
    const t = setup();
    expect(() => t.controller.history({})).toThrow(BadRequestException);
    expect(() => t.controller.progress({})).toThrow(BadRequestException);
  });

  it('đăng ký trước controller có `GET :id`', () => {
    const list = meta('controllers', CasesGarageModule) as unknown[];
    const at = list.indexOf(CasesGarageExportController);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(list.indexOf(CasesGarageController));
  });
});
