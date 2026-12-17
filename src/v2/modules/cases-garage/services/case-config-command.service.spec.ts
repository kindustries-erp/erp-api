import { BadRequestException } from '@nestjs/common';
import { StrictCustomFieldsHelper } from '@/module-config/helpers/strict-custom-fields.helper';
import { CaseOrigin } from '../entities/case-garage.enums';
import { NATIVE_CASE_DEBT_SYNC } from '../helpers/native-case-debt.notify';
import { CaseConfigCommandService } from './case-config-command.service';

const baseCase = {
  id: 'id1',
  origin: CaseOrigin.KGARA_SYNC,
  accountKey: 'MAIN',
  classification: 'SUA_CHUA',
  categoryId: 'c1',
  classificationManuallyCleared: false,
  excludeFromReports: false,
  excludeFromDebt: false,
  internalNotes: null,
  sourceSnapshot: { classification: 'SUA_CHUA' },
  overrides: { excludeFromDebt: true },
};

interface Options {
  current?: Record<string, unknown>;
  ojHasInvoice?: boolean;
  category?: unknown;
}

/** Transaction giả: lệnh ghi chỉ vào `committed` khi callback không ném lỗi. */
function setup(options: Options = {}) {
  const current = { ...baseCase, ...options.current };
  const committed: Array<{ table: string; patch: Record<string, unknown> }> =
    [];
  const pending: typeof committed = [];
  const events: string[] = [];
  const manager = {
    update: jest.fn((entity: { name: string }, _w, patch) => {
      pending.push({ table: entity.name, patch });
      return Promise.resolve({
        affected: 1,
      });
    }),
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(options.category ?? null),
    query: jest
      .fn()
      .mockResolvedValue([{ has: options.ojHasInvoice ?? false }]),
  };
  const dataSource = {
    transaction: jest.fn(async (run: (m: unknown) => Promise<unknown>) => {
      pending.length = 0;
      const out = await run(manager);
      committed.push(...pending);
      events.push('commit');
      return out;
    }),
  };
  const cases = { findOwned: jest.fn().mockResolvedValue(current) };
  const projectCase = jest.fn(() => {
    events.push('ledger');
    return Promise.resolve();
  });
  const syncCase = jest.fn(() => {
    events.push('native-sync');
    return Promise.resolve();
  });
  const moduleRef = {
    get: (token: string) =>
      token === NATIVE_CASE_DEBT_SYNC
        ? { syncCase }
        : { refreshCaseDebts: projectCase },
  };
  const service = new CaseConfigCommandService(
    dataSource as never,
    cases as never,
    moduleRef as never,
  );
  const patchOf = (table: string) =>
    committed.find((c) => c.table === table)?.patch;
  return {
    service,
    cases,
    committed,
    events,
    projectCase,
    syncCase,
    manager,
    patchOf,
  };
}

describe('CaseConfigCommandService', () => {
  let saveAttrs: jest.SpyInstance;
  beforeEach(() => {
    saveAttrs = jest
      .spyOn(StrictCustomFieldsHelper, 'saveInTx')
      .mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('khóa dòng, chỉ ghi V2, gỡ sửa đè', async () => {
    const t = setup();
    await t.service.updateConfig('b1', 'id1', {
      excludeFromDebt: true,
      internalNotes: ' gọi lại ',
    });
    expect(t.cases.findOwned).toHaveBeenCalledWith(
      expect.anything(),
      'b1',
      'id1',
      true,
    );
    expect(t.patchOf('CaseGarage')).toEqual({
      excludeFromDebt: true,
      internalNotes: 'gọi lại',
      sourceSnapshot: {
        classification: 'SUA_CHUA',
        excludeFromDebt: true,
        internalNotes: 'gọi lại',
      },
      overrides: {},
    });
    expect(t.committed.map((c) => c.table)).toEqual(['CaseGarage']);
  });

  it('ghi chú sửa chữa là field chỉ V2 có: phiếu đồng bộ ghi thẳng cột, không snapshot, không sửa đè', async () => {
    const t = setup();
    const change = await t.service.updateConfig(undefined, 'id1', {
      completionNote: ' Thay lọc gió lần sau ',
    });
    expect(t.patchOf('CaseGarage')).toEqual({
      completionNote: 'Thay lọc gió lần sau',
      sourceSnapshot: { classification: 'SUA_CHUA' },
      overrides: { excludeFromDebt: true },
    });
    expect(change.after.completionNote).toBe('Thay lọc gió lần sau');
    expect(t.projectCase).not.toHaveBeenCalled();
  });

  it('phiếu nhập tay: ghi chú sửa chữa rỗng thành null', async () => {
    const t = setup({ current: { origin: CaseOrigin.NATIVE } });
    await t.service.updateConfig(undefined, 'id1', { completionNote: '  ' });
    expect(t.patchOf('CaseGarage')).toEqual({ completionNote: null });
  });

  it('gọi sổ nợ sau commit khi cờ công nợ đổi, trả ảnh chụp trước và sau', async () => {
    const t = setup();
    const change = await t.service.updateConfig(undefined, 'id1', {
      excludeFromReports: true,
    });
    expect(t.events).toEqual(['commit', 'ledger']);
    expect(t.projectCase).toHaveBeenCalledWith('id1');
    expect(change.before.excludeFromReports).toBe(false);
    expect(change.after.excludeFromReports).toBe(true);
    expect(change.after.customAttributes).toEqual({});
  });

  it('chỉ đổi ghi chú thì không gọi sổ nợ', async () => {
    const t = setup();
    await t.service.updateConfig(undefined, 'id1', { internalNotes: 'a' });
    expect(t.projectCase).not.toHaveBeenCalled();
  });

  it('thuộc tính sai thì rollback, không gọi sổ nợ', async () => {
    saveAttrs.mockRejectedValue(new BadRequestException('khóa lạ'));
    const t = setup();
    await expect(
      t.service.updateConfig(undefined, 'id1', {
        excludeFromDebt: true,
        customAttributes: { la: '1' },
      }),
    ).rejects.toThrow(BadRequestException);
    expect(t.committed).toEqual([]);
    expect(t.projectCase).not.toHaveBeenCalled();
  });

  it('phiếu nhập tay chỉ ghi V2; đổi cờ nợ thì làm lại sổ nợ V2 trong transaction', async () => {
    const t = setup({ current: { origin: CaseOrigin.NATIVE } });
    await t.service.updateConfig(undefined, 'id1', { excludeFromDebt: true });
    expect(t.patchOf('CaseGarage')).toEqual({ excludeFromDebt: true });
    expect(t.projectCase).not.toHaveBeenCalled();
    expect(t.syncCase).toHaveBeenCalledWith(t.manager, 'id1', null);
    expect(t.events).toEqual(['native-sync', 'commit']);
  });

  it('phiếu nhập tay chỉ đổi ghi chú thì không làm lại sổ nợ', async () => {
    const t = setup({ current: { origin: CaseOrigin.NATIVE } });
    await t.service.updateConfig(undefined, 'id1', { internalNotes: 'a' });
    expect(t.syncCase).not.toHaveBeenCalled();
  });

  it('xe ngoài: cờ công nợ theo hóa đơn, bỏ qua giá trị client', async () => {
    const t = setup({
      current: { classification: 'OJ' },
      ojHasInvoice: false,
    });
    await t.service.updateConfig(undefined, 'id1', { excludeFromDebt: false });
    expect(t.patchOf('CaseGarage')).toMatchObject({ excludeFromDebt: true });
  });

  it('tài khoản OJ không đổi sang loại khác, không ghi gì', async () => {
    const t = setup({
      current: { accountKey: 'OJ', classification: 'OJ' },
    });
    await expect(
      t.service.updateConfig(undefined, 'id1', { classification: 'KHAC' }),
    ).rejects.toThrow(BadRequestException);
    expect(t.committed).toEqual([]);
  });

  it('chỉ gửi thuộc tính thì không ghi cột vụ việc', async () => {
    const t = setup();
    await t.service.updateConfig(undefined, 'id1', {
      customAttributes: { a: '1' },
    });
    expect(t.committed).toEqual([]);
    expect(saveAttrs).toHaveBeenCalledWith(
      expect.anything(),
      'GARAGE_CASE',
      'id1',
      { a: '1' },
    );
  });
});
