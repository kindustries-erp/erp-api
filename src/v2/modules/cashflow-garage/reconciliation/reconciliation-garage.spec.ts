import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';

import { AppModule } from '@/app.module';
import {
  RBAC_PERMISSIONS_KEY,
  type RequiredPermission,
} from '@/auth/decorators/require-permissions.decorator';

import { ReconciliationGarageController } from './reconciliation-garage.controller';
import { ReconciliationGarageModule } from './reconciliation-garage.module';
import { ReconciliationGarageWebController } from './reconciliation-garage-web.controller';
import { ReconciliationGarageService } from './reconciliation-garage.service';

const permsOf = (method: keyof ReconciliationGarageController) =>
  (
    Reflect.getMetadata(
      RBAC_PERMISSIONS_KEY,
      ReconciliationGarageController.prototype[method],
    ) as RequiredPermission[]
  ).map((p) => `${p.resource}:${p.action}`);

describe('ReconciliationGarage wiring và quyền', () => {
  it('app.module đăng ký module; route api/v2/cashflow-garage/reconciliation', () => {
    expect(Reflect.getMetadata('imports', AppModule)).toContain(
      ReconciliationGarageModule,
    );
    expect(Reflect.getMetadata('path', ReconciliationGarageController)).toBe(
      'api/v2/cashflow-garage/reconciliation',
    );
  });

  it('tải/xem dùng READ, preview/apply dùng CREATE, hoàn tác cần CREATE + DELETE', () => {
    expect(permsOf('export')).toEqual(['garage_cashflow:read']);
    expect(permsOf('history')).toEqual(['garage_cashflow:read']);
    expect(permsOf('file')).toEqual(['garage_cashflow:read']);
    expect(permsOf('preview')).toEqual(['garage_cashflow:create']);
    expect(permsOf('apply')).toEqual(['garage_cashflow:create']);
    expect(permsOf('discard')).toEqual(['garage_cashflow:create']);
    expect(permsOf('revert')).toEqual([
      'garage_cashflow:create',
      'garage_cashflow:delete',
    ]);
  });
});

describe('Phiên đối soát trên web: route và quyền', () => {
  const permOf = (method: keyof ReconciliationGarageWebController) =>
    (
      Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        ReconciliationGarageWebController.prototype[method],
      ) as RequiredPermission[]
    ).map((p) => p.action);

  it('khai trước controller chung để `web-sessions` không bị hiểu là mã lô', () => {
    expect(
      Reflect.getMetadata('controllers', ReconciliationGarageModule),
    ).toEqual([
      ReconciliationGarageWebController,
      ReconciliationGarageController,
    ]);
  });

  it('mở, đọc, làm mới dùng READ; lưu nháp và kiểm tra dùng CREATE', () => {
    expect(permOf('open')).toEqual(['read']);
    expect(permOf('get')).toEqual(['read']);
    expect(permOf('refresh')).toEqual(['read']);
    expect(permOf('saveDraft')).toEqual(['create']);
    expect(permOf('preview')).toEqual(['create']);
  });
});

describe('ReconciliationGarageService (facade)', () => {
  const setup = () => {
    const exporter = { export: jest.fn().mockResolvedValue({}) };
    const previewer = { preview: jest.fn().mockResolvedValue({}) };
    const applier = {
      apply: jest.fn().mockResolvedValue({}),
      revert: jest.fn().mockResolvedValue({}),
      discard: jest.fn().mockResolvedValue({}),
    };
    const query = {
      require: jest.fn().mockResolvedValue({ id: 'b1', kind: 'EXPORT' }),
      history: jest.fn().mockResolvedValue({}),
      detail: jest.fn().mockResolvedValue({}),
    };
    const files = {
      read: jest.fn().mockResolvedValue({}),
      readResult: jest.fn().mockResolvedValue({}),
      storeResult: jest.fn().mockResolvedValue({}),
    };
    const access = {
      assertCanReadFile: jest.fn().mockResolvedValue(undefined),
      assertCanAllocate: jest.fn().mockResolvedValue(undefined),
    };
    const facade = new ReconciliationGarageService(
      exporter as never,
      previewer as never,
      applier as never,
      query as never,
      files as never,
      access as never,
    );
    return { access, facade, exporter, applier, query, files };
  };
  const caller = { userId: 'u1' };

  it('export: cần kỳ hoặc PDV; kỳ đảo ngược bị chặn; theo PDV thì bỏ kỳ và bỏ trùng id', async () => {
    const { facade, exporter } = setup();
    expect(() => facade.export(caller, {})).toThrow(BadRequestException);
    expect(() =>
      facade.export(caller, { dateFrom: '2026-12-31', dateTo: '2026-12-01' }),
    ).toThrow('Từ ngày phải trước đến ngày');
    await facade.export(caller, {
      dateFrom: '2026-12-01',
      caseIds: ['c1', 'c1'],
    });
    expect(exporter.export).toHaveBeenCalledWith(
      { dateFrom: null, dateTo: null, caseIds: ['c1'] },
      'u1',
    );
  });

  it('preview: thiếu file hoặc file không phải xlsx thì 400', async () => {
    const { facade } = setup();
    await expect(facade.preview(caller, undefined)).rejects.toThrow(
      'Chưa chọn file đối chiếu',
    );
    await expect(
      facade.preview(caller, {
        originalname: 'x.xlsx',
        buffer: Buffer.from('abc'),
      }),
    ).rejects.toThrow('Không đọc được file Excel');
  });

  it('apply/revert: kiểm lô tồn tại trước khi ghi, không theo chi nhánh', async () => {
    const { facade, applier, query } = setup();
    await facade.apply(caller, 'b1', ['create:3']);
    expect(query.require).toHaveBeenCalledWith('b1');
    expect(applier.apply).toHaveBeenCalledWith('b1', ['create:3'], caller);
    query.require.mockRejectedValueOnce(new Error('404'));
    await expect(facade.revert(caller, 'b1', true)).rejects.toThrow('404');
    expect(applier.revert).not.toHaveBeenCalled();
  });

  it('apply: lưu file kết quả sau khi áp; lưu lỗi thì lần áp vẫn thành công', async () => {
    const { facade, applier, files } = setup();
    applier.apply.mockResolvedValue({ applied: 1 });
    await expect(facade.apply(caller, 'b1', ['create:3'])).resolves.toEqual({
      applied: 1,
    });
    expect(files.storeResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b1' }),
      'u1',
    );
    files.storeResult.mockRejectedValueOnce(new Error('S3'));
    await expect(facade.apply(caller, 'b1', ['create:3'])).resolves.toEqual({
      applied: 1,
    });
  });

  it('discard và file: variant result đọc file kết quả, mặc định file gốc', async () => {
    const { facade, applier, files } = setup();
    await facade.discard(caller, 'b1');
    expect(applier.discard).toHaveBeenCalledWith('b1', caller);
    await facade.file(caller, 'b1');
    expect(files.read).toHaveBeenCalled();
    await facade.file(caller, 'b1', 'result');
    expect(files.readResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b1' }),
      'u1',
    );
  });

  it('lô làm trên web: không dựng file kết quả, không cho tải file', async () => {
    const { facade, query, files } = setup();
    query.require.mockResolvedValue({ id: 'b1', channel: 'WEB' });
    await facade.apply(caller, 'b1', ['x']);
    expect(files.storeResult).not.toHaveBeenCalled();
    await expect(facade.file(caller, 'b1')).rejects.toThrow(
      'Lần đối soát trên web không có file',
    );
  });
});
