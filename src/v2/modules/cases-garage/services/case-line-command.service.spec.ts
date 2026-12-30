import { BadRequestException } from '@nestjs/common';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { CaseLineCommandService } from './case-line-command.service';

const syncLine = {
  id: 'l1',
  externalId: 'E1',
  overrides: {},
  sourceSnapshot: { partsCost: '0.00', description: 'a' },
};

const syncHeader = {
  id: 'c1',
  origin: CaseOrigin.KGARA_SYNC,
  status: CaseStatus.IN_PROGRESS,
  paidAmount: '0.00',
  quoteDetail: null,
  customerPhone: null,
  overrides: {},
  sourceSnapshot: { totalAmountWithTax: '1000.00', revenue: null },
};
const liveLine = {
  id: 'l9',
  amountBeforeTax: '200.00',
  vatRate: 0,
  amountWithTax: '200.00',
  productTypeCode: 'DV',
  overrides: {},
};

const make = (origin: CaseOrigin, line: Record<string, unknown> = syncLine) => {
  const manager = {
    update: jest.fn(),
    findOne: jest.fn().mockResolvedValue({ ...syncHeader, origin }),
    find: jest.fn().mockResolvedValue([liveLine]),
  };
  const ds = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
  const cases = {
    findOwned: jest
      .fn()
      .mockResolvedValue({ id: 'c1', origin, accountKey: 'MAIN' }),
    reload: jest.fn().mockResolvedValue({ id: 'c1' }),
    refreshAmounts: jest.fn(),
    refreshSyncedDebts: jest.fn(),
  };
  const lines = {
    add: jest.fn(),
    remove: jest.fn(),
    replaceOne: jest.fn(),
    toFields: jest.fn().mockReturnValue({ description: 'b' }),
    findLine: jest.fn().mockResolvedValue(line),
    recompute: jest.fn(),
  };
  const svc = new CaseLineCommandService(
    ds as never,
    cases as never,
    lines as never,
  );
  return { svc, manager, lines, cases };
};

describe('CaseLineCommandService', () => {
  it('SYNC: thêm dòng nhập tay không qua bộ tính của phiếu NATIVE', async () => {
    const { svc, lines } = make(CaseOrigin.KGARA_SYNC);
    await svc.add('B1', 'c1', { productCode: 'X' } as never);
    expect(lines.add).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { productCode: 'X' },
      false,
    );
  });

  it('dòng sync: sửa partsCost ghi cột hiệu lực + overrides, không tính lại tổng', async () => {
    const { svc, lines, manager } = make(CaseOrigin.KGARA_SYNC);
    await svc.updatePartsCost('B1', 'c1', 'l1', 12.5);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'l1' },
      { partsCost: '12.50', overrides: { partsCost: true } },
    );
    expect(lines.recompute).not.toHaveBeenCalled();
  });

  it('dòng sync: thay dòng đánh dấu override field khác snapshot', async () => {
    const { svc, manager } = make(CaseOrigin.KGARA_SYNC);
    await svc.replace('B1', 'c1', 'l1', { description: 'b' } as never);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'l1' },
      { description: 'b', overrides: { description: true } },
    );
  });

  it('dòng sync: xóa đặt _deleted, không xóa cứng', async () => {
    const { svc, lines, manager } = make(CaseOrigin.KGARA_SYNC);
    await svc.remove('B1', 'c1', 'l1');
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'l1' },
      { overrides: { _deleted: true } },
    );
    expect(lines.remove).not.toHaveBeenCalled();
  });

  it('dòng nhập tay (xe NATIVE): ghi trực tiếp và tính lại tổng', async () => {
    const { svc, lines, manager } = make(CaseOrigin.NATIVE, {
      id: 'l1',
      externalId: null,
      overrides: {},
    });
    await svc.updatePartsCost('B1', 'c1', 'l1', 5);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'l1' },
      { partsCost: '5.00' },
    );
    expect(lines.recompute).toHaveBeenCalledWith(expect.anything(), 'c1');
    await svc.remove('B1', 'c1', 'l1');
    expect(lines.remove).toHaveBeenCalled();
  });
});

describe('CaseLineCommandService: tổng tiền phiếu KGara sau khi sửa dòng', () => {
  const totalsUpdate = (manager: { update: jest.Mock }) =>
    manager.update.mock.calls.find((c) => c[1]?.id === 'c1')?.[2];

  it('thêm dòng: tổng tính theo dòng hiệu lực, ghi sửa đè, rồi tính lại đã thu/còn thu', async () => {
    const { svc, manager, cases } = make(CaseOrigin.KGARA_SYNC);
    await svc.add('B1', 'c1', { productCode: 'X' } as never);
    const written = totalsUpdate(manager);
    expect(written.totalAmountWithTax).toBe('200.00');
    expect(written.overrides).toMatchObject({ totalAmountWithTax: true });
    expect(cases.refreshAmounts).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 'c1' }),
    );
    expect(cases.refreshSyncedDebts).toHaveBeenCalledWith({ id: 'c1' });
  });

  it('dòng đã xóa (_deleted) không tính vào tổng', async () => {
    const { svc, manager } = make(CaseOrigin.KGARA_SYNC);
    manager.find.mockResolvedValue([
      liveLine,
      { ...liveLine, id: 'l8', overrides: { _deleted: true } },
    ]);
    await svc.remove('B1', 'c1', 'l1');
    expect(totalsUpdate(manager).totalAmountWithTax).toBe('200.00');
  });

  it('tổng trùng giá trị KGara thì không đánh dấu sửa đè', async () => {
    const { svc, manager } = make(CaseOrigin.KGARA_SYNC);
    manager.findOne.mockResolvedValue({
      ...syncHeader,
      sourceSnapshot: { totalAmountWithTax: '200.00' },
    });
    await svc.add('B1', 'c1', {} as never);
    expect(totalsUpdate(manager).overrides.totalAmountWithTax).toBeUndefined();
  });

  it('phiếu NATIVE: không đi đường tổng sửa đè', async () => {
    const { svc, manager, cases } = make(CaseOrigin.NATIVE, {
      id: 'l1',
      externalId: null,
      overrides: {},
    });
    await svc.remove('B1', 'c1', 'l1');
    expect(totalsUpdate(manager)).toBeUndefined();
    expect(cases.refreshAmounts).not.toHaveBeenCalled();
  });
});

describe('CaseLineCommandService: sổ nợ phiếu V2 đã Hoàn thành', () => {
  const makeDebt = (
    status: CaseStatus,
    hasLiveAllocations: boolean,
    origin = CaseOrigin.NATIVE,
  ) => {
    const manager = {
      update: jest.fn(),
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };
    const ds = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
    const header = { id: 'c1', origin, status, accountKey: 'MAIN' };
    const cases = {
      findOwned: jest.fn().mockResolvedValue(header),
      reload: jest.fn().mockResolvedValue({ id: 'c1' }),
      refreshAmounts: jest.fn(),
      refreshSyncedDebts: jest.fn(),
    };
    const lines = {
      add: jest.fn(),
      remove: jest.fn(),
      replaceOne: jest.fn(),
      findLine: jest.fn().mockResolvedValue({ id: 'l1', externalId: null }),
      recompute: jest.fn(),
    };
    const port = {
      syncCase: jest.fn(),
      hasLiveAllocations: jest.fn().mockResolvedValue(hasLiveAllocations),
    };
    const moduleRef = { get: () => port };
    const svc = new CaseLineCommandService(
      ds as never,
      cases as never,
      lines as never,
      moduleRef as never,
    );
    return { svc, manager, lines, port };
  };

  it('Hoàn thành, chưa có phiếu thu trừ nợ: sửa dòng rồi làm lại sổ nợ cùng transaction', async () => {
    const { svc, manager, lines, port } = makeDebt(CaseStatus.COMPLETED, false);
    await svc.updatePartsCost('B1', 'c1', 'l1', 10);
    expect(lines.recompute).toHaveBeenCalled();
    expect(port.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
  });

  it('Hoàn thành và có phiếu thu trừ nợ: chặn thêm, sửa, xóa dòng (Q6)', async () => {
    const { svc, lines, port } = makeDebt(CaseStatus.COMPLETED, true);
    await expect(svc.add('B1', 'c1', {} as never)).rejects.toThrow(
      BadRequestException,
    );
    await expect(svc.remove('B1', 'c1', 'l1')).rejects.toThrow(
      BadRequestException,
    );
    await expect(svc.replace('B1', 'c1', 'l1', {} as never)).rejects.toThrow(
      BadRequestException,
    );
    expect(lines.add).not.toHaveBeenCalled();
    expect(lines.remove).not.toHaveBeenCalled();
    expect(port.syncCase).not.toHaveBeenCalled();
  });

  it('chưa Hoàn thành: không kiểm phân bổ, không làm lại sổ nợ', async () => {
    const { svc, port } = makeDebt(CaseStatus.IN_PROGRESS, true);
    await svc.add('B1', 'c1', {} as never);
    expect(port.hasLiveAllocations).not.toHaveBeenCalled();
    expect(port.syncCase).not.toHaveBeenCalled();
  });

  it('phiếu KGara: không đi đường sổ nợ V2', async () => {
    const { svc, port } = makeDebt(
      CaseStatus.COMPLETED,
      true,
      CaseOrigin.KGARA_SYNC,
    );
    await svc.add('B1', 'c1', {} as never);
    expect(port.hasLiveAllocations).not.toHaveBeenCalled();
    expect(port.syncCase).not.toHaveBeenCalled();
  });
});

describe('CaseLineCommandService: trừ kho theo phiếu dịch vụ (stock)', () => {
  const build = (enabled: Date | null) => {
    const stock = {
      enabledFrom: jest.fn(() => enabled),
      syncCase: jest.fn(),
      findByCase: jest.fn(),
    };
    const manager = { update: jest.fn(), find: jest.fn() };
    const ds = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
    const cases = {
      findOwned: jest.fn().mockResolvedValue({
        id: 'c1',
        origin: CaseOrigin.NATIVE,
        status: CaseStatus.IN_PROGRESS,
      }),
      reload: jest.fn().mockResolvedValue({ id: 'c1' }),
      refreshAmounts: jest.fn(),
      refreshSyncedDebts: jest.fn(),
    };
    const lines = {
      add: jest.fn(),
      remove: jest.fn(),
      replaceOne: jest.fn(),
      findLine: jest.fn().mockResolvedValue({ id: 'l9', externalId: null }),
      recompute: jest.fn(),
    };
    const svc = new CaseLineCommandService(
      ds as never,
      cases as never,
      lines as never,
      { get: () => stock } as never,
    );
    return { svc, stock, manager, lines, cases };
  };

  it('stock: thêm, sửa, xóa dòng đều khớp lại phiếu xuất sau khi ghi dòng, cùng transaction', async () => {
    const { svc, stock, manager, lines } = build(new Date('2026-12-01'));
    await svc.add('B1', 'c1', { productCode: 'PT-1' } as never);
    await svc.replace('B1', 'c1', 'l9', { productCode: 'PT-1' } as never);
    await svc.remove('B1', 'c1', 'l9');
    expect(stock.syncCase).toHaveBeenCalledTimes(3);
    expect(stock.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
    expect(lines.add.mock.invocationCallOrder[0]).toBeLessThan(
      stock.syncCase.mock.invocationCallOrder[0],
    );
  });

  it('stock: chưa đặt ngày bật thì sửa dòng không đụng kho', async () => {
    const { svc, stock } = build(null);
    await svc.add('B1', 'c1', { productCode: 'PT-1' } as never);
    expect(stock.syncCase).not.toHaveBeenCalled();
  });

  it('stock: cổng kho lỗi thì lệnh sửa dòng lỗi theo (rollback)', async () => {
    const { svc, stock, cases } = build(new Date('2026-12-01'));
    stock.syncCase.mockRejectedValueOnce(new BadRequestException('x'));
    await expect(
      svc.add('B1', 'c1', { productCode: 'PT-1' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(cases.reload).not.toHaveBeenCalled();
  });
});
