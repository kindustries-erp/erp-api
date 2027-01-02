import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { SpreadsheetExportFormat } from '@/v2/core/engines/spreadsheet';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PersonalScopeGuard } from '@/auth/guards/personal-scope.guard';
import { SpreadsheetPersonalController } from './spreadsheet-personal.controller';
import { SpreadsheetPersonalService } from '../spreadsheet-personal.service';

describe('SpreadsheetPersonalController', () => {
  it('attaches JwtAuthGuard and PersonalScopeGuard at controller level', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      SpreadsheetPersonalController,
    );
    expect(guards).toEqual([JwtAuthGuard, PersonalScopeGuard]);
  });

  it('PersonalScopeGuard rejects missing user sub and impersonation', () => {
    const guard = new PersonalScopeGuard();
    const makeCtx = (user?: { sub?: string; impersonatorId?: string }) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ user }),
        }),
      }) as never;

    expect(() => guard.canActivate(makeCtx(undefined))).toThrow(
      ForbiddenException,
    );
    expect(() =>
      guard.canActivate(makeCtx({ sub: 'user-1', impersonatorId: 'admin-1' })),
    ).toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx({ sub: 'user-1' }))).toBe(true);
  });

  it('delegates findAll and exportPayload to SpreadsheetPersonalService', async () => {
    const mockService = {
      findAll: jest.fn().mockResolvedValue({ items: [], pagination: {} }),
      exportPayload: jest.fn().mockResolvedValue({
        buffer: Buffer.from('xlsx'),
        fileName: 'Test.xlsx',
      }),
    } as unknown as SpreadsheetPersonalService;

    const controller = new SpreadsheetPersonalController(mockService);
    await controller.findAll({ page: 1 }, { user: { sub: 'u-1' } });
    expect(mockService.findAll).toHaveBeenCalledWith({ page: 1 }, 'u-1');

    const res = {
      setHeader: jest.fn(),
      send: jest.fn(),
    } as never;
    await controller.exportPayload({ title: 'Test', sheets: [] }, res);
    expect(mockService.exportPayload).toHaveBeenCalled();
  });

  it.each([
    [
      SpreadsheetExportFormat.XLSX,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    [
      SpreadsheetExportFormat.XLSM,
      'application/vnd.ms-excel.sheet.macroEnabled.12',
    ],
  ])('exportPayload trả đúng Content-Type cho %s', async (format, mime) => {
    const controller = new SpreadsheetPersonalController({
      exportPayload: jest.fn().mockResolvedValue({
        buffer: Buffer.from('x'),
        fileName: `Test.${format}`,
        format,
      }),
    } as unknown as SpreadsheetPersonalService);
    const setHeader = jest.fn();
    await controller.exportPayload({ title: 'Test', sheets: [], format }, {
      setHeader,
      send: jest.fn(),
    } as never);
    expect(setHeader).toHaveBeenCalledWith('Content-Type', mime);
  });
});
