import { CasesGarageService } from './cases-garage.service';

jest.mock('./helpers/case-response.mapper', () => ({
  toCaseResponse: (c: unknown) => c,
}));

function setup(promoted = false) {
  const events: string[] = [];
  const tx = { name: 'tx' };
  const dataSource = {
    manager: { name: 'default' },
    transaction: jest.fn(async (run: (m: unknown) => Promise<unknown>) => {
      const out = await run(tx);
      events.push('commit');
      return out;
    }),
  };
  const log = <T>(name: string, value: T) =>
    jest.fn((..._args: unknown[]) => {
      events.push(name);
      return Promise.resolve(value);
    });
  const change = { before: { a: 1 }, after: { a: 2 }, debtsStale: true };
  const commands = {
    findOwned: log('lock', { id: 'id1' }),
    update: log('header', { id: 'header' }),
    reload: log('reload', { id: 'reloaded' }),
  };
  const config = {
    applyInTransaction: log('config', change),
    updateConfig: log('updateConfig', change),
    afterCommit: log('afterCommit', undefined),
  };
  const intake = {
    createOrPromote: jest.fn().mockResolvedValue({
      case: { id: 'k1', caseCode: 'GR-PDV2612-0001' },
      promoted,
    }),
  };
  const none = {} as never;
  const service = new CasesGarageService(
    dataSource as never,
    commands as never,
    none,
    none,
    none,
    config as never,
    intake as never,
  );
  return { service, commands, config, dataSource, events, tx, change, intake };
}

describe('CasesGarageService: ghi cấu hình', () => {
  it('PATCH :id không có field ERP đi thẳng luồng header', async () => {
    const t = setup();
    const audit = jest.fn();
    await t.service.update('B1', 'id1', { diagnosis: 'x' }, audit);
    expect(t.commands.update).toHaveBeenCalledWith('B1', 'id1', {
      diagnosis: 'x',
    });
    expect(t.config.applyInTransaction).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('trộn hai loại field: khóa, ghi cấu hình rồi header cùng transaction, sổ nợ sau commit', async () => {
    const t = setup();
    const audit = jest.fn();
    const out = await t.service.update(
      'B1',
      'id1',
      { diagnosis: 'x', excludeFromDebt: true },
      audit,
    );
    expect(t.events).toEqual([
      'lock',
      'config',
      'header',
      'commit',
      'afterCommit',
    ]);
    expect(t.commands.findOwned).toHaveBeenCalledWith(t.tx, 'B1', 'id1', true);
    expect(t.commands.update).toHaveBeenCalledWith(
      'B1',
      'id1',
      { diagnosis: 'x' },
      t.tx,
    );
    expect(audit).toHaveBeenCalledWith(t.change);
    expect(out.data).toEqual({ id: 'header' });
  });

  it('chỉ field ERP thì không gọi luồng header', async () => {
    const t = setup();
    await t.service.update(undefined, 'id1', { internalNotes: 'a' });
    expect(t.commands.update).not.toHaveBeenCalled();
    expect(t.commands.reload).toHaveBeenCalledWith(t.tx, 'id1');
  });

  it('header lỗi thì không commit, không gọi sổ nợ và audit', async () => {
    const t = setup();
    t.commands.update.mockRejectedValue(new Error('trùng mã'));
    const audit = jest.fn();
    await expect(
      t.service.update(
        undefined,
        'id1',
        { caseCode: 'X', excludeFromDebt: true },
        audit,
      ),
    ).rejects.toThrow('trùng mã');
    expect(t.events).not.toContain('commit');
    expect(t.config.afterCommit).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('PATCH config: gọi lệnh cấu hình rồi trả phiếu đọc lại', async () => {
    const t = setup();
    const audit = jest.fn();
    const out = await t.service.updateConfig('B1', 'id1', {}, audit);
    expect(t.events).toEqual(['updateConfig', 'reload']);
    expect(t.commands.reload).toHaveBeenCalledWith(t.dataSource.manager, 'id1');
    expect(audit).toHaveBeenCalledWith(t.change);
    expect(out.data).toEqual({ id: 'reloaded' });
  });
});

describe('CasesGarageService.create', () => {
  const dto = { licensePlate: '51A-12345' };

  it('không có phiếu Tiếp nhận cùng biển: tạo mới', async () => {
    const t = setup(false);
    const out = await t.service.create('B1', dto, 'u1');
    expect(t.intake.createOrPromote).toHaveBeenCalledWith('B1', dto, 'u1');
    expect(out).toEqual({
      message: 'Đã tạo vụ việc',
      data: { id: 'k1', caseCode: 'GR-PDV2612-0001' },
    });
  });

  it('dùng lại phiếu Tiếp nhận cùng biển: báo chuyển sang Báo giá, có cờ promoted', async () => {
    const t = setup(true);
    const out = await t.service.create('B1', dto, 'u1');
    expect(out).toMatchObject({
      message: 'Đã chuyển phiếu GR-PDV2612-0001 từ Tiếp nhận sang Báo giá',
      promoted: true,
      data: { id: 'k1' },
    });
  });
});
