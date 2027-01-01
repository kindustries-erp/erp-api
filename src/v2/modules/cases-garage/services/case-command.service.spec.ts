import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { CASE_STOCK_ISSUE_SYNC } from '../helpers/case-stock-issue.notify';
import { CaseCommandService } from './case-command.service';

jest.mock('../helpers/garage-case-code.helper', () => ({
  nextGarageCaseCode: jest.fn().mockResolvedValue('GR-PDV2611-0001'),
  isOjCaseInput: jest.fn().mockResolvedValue(false),
}));

type StockPort = {
  enabledFrom: jest.Mock;
  syncCase: jest.Mock;
  findByCase: jest.Mock;
};

const make = (current: Record<string, unknown> | null, stock?: StockPort) => {
  const manager = {
    findOne: jest.fn().mockResolvedValue(current),
    findOneOrFail: jest.fn().mockResolvedValue({ id: 'c1' }),
    create: jest.fn((_e: unknown, v: unknown) => v),
    save: jest.fn(async (_e: unknown, v: Record<string, unknown>) => ({
      id: 'c1',
      ...v,
    })),
    update: jest.fn().mockResolvedValue(undefined),
    // Tra chi nhánh: có tham số id thì trả đúng id, tra theo mã thì trả Phổ Quang.
    query: jest.fn(async (sql: string, params?: unknown[]) =>
      sql.includes('branches_management')
        ? [
            {
              id: sql.includes('code = $1') ? 'PQ-ID' : params?.[0],
              name: 'CN',
            },
          ]
        : [{ exists: 1 }],
    ),
  };
  const ds = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
  const lines = { replaceAll: jest.fn(), recompute: jest.fn() };
  const projector = { recomputeAmounts: jest.fn() };
  const customers = {
    resolve: jest.fn().mockResolvedValue({
      id: 'g1',
      code: 'KHG-0001',
      name: 'Khách G',
      phone: '84912345678',
    }),
    linkCase: jest.fn().mockResolvedValue(undefined),
  };
  const debts = {
    syncCase: jest.fn(),
    hasLiveAllocations: jest.fn().mockResolvedValue(false),
  };
  const svc = new CaseCommandService(
    ds as never,
    lines as never,
    projector as never,
    customers as never,
    {
      get: (token: unknown) => {
        if (token !== CASE_STOCK_ISSUE_SYNC) return debts;
        if (!stock) throw new Error('no provider');
        return stock;
      },
    } as never,
  );
  return { svc, manager, lines, projector, customers, debts };
};

const owned = (origin: CaseOrigin, status = CaseStatus.INTAKE) => ({
  id: 'c1',
  origin,
  status,
  branchId: 'B1',
  accountKey: 'MAIN',
});

describe('CaseCommandService', () => {
  it('create: NATIVE, mặc định Báo giá và lên bảng Tiến độ xưởng, chi nhánh ERP từ tham số, không có UUID KGara, tự sinh mã, ghi dòng', async () => {
    const { svc, manager, lines } = make(null);
    await svc.create(
      'B1',
      { licensePlate: '30A-1', services: [{ productCode: 'X' }] } as never,
      'u1',
    );
    const created = manager.create.mock.calls[0][1] as Record<string, unknown>;
    expect(created).toMatchObject({
      origin: CaseOrigin.NATIVE,
      branchId: 'B1',
      branchExternalId: null,
      accountKey: 'MAIN',
      caseCode: 'GR-PDV2611-0001',
      status: CaseStatus.QUOTED,
      kgaraStatusCode: 1,
      workshopTrackedAt: expect.any(Date),
      workshopTrackedBy: 'u1',
      createdBy: 'u1',
    });
    expect(lines.replaceAll).toHaveBeenCalledTimes(1);
  });

  it('create: Tiến độ xưởng truyền trạng thái ban đầu Tiếp nhận', async () => {
    const { svc, manager } = make(null);
    await svc.create(
      'B1',
      { licensePlate: '30A-1' } as never,
      'u1',
      undefined,
      CaseStatus.INTAKE,
    );
    const created = manager.create.mock.calls[0][1] as Record<string, unknown>;
    expect(created).toMatchObject({
      status: CaseStatus.INTAKE,
      kgaraStatusCode: 0,
    });
  });

  it('create: không gửi ngày phiếu thì lấy lúc tạo; có gửi thì giữ', async () => {
    const { svc, manager } = make(null);
    const before = Date.now();
    await svc.create(undefined, { licensePlate: '30A-1' } as never, 'u1');
    const issuedAt = (manager.create.mock.calls[0][1] as { issuedAt: Date })
      .issuedAt;
    expect(issuedAt).toBeInstanceOf(Date);
    expect(issuedAt.getTime()).toBeGreaterThanOrEqual(before);

    await svc.create(
      undefined,
      { licensePlate: '30A-1', issuedAt: '2026-12-01T08:00:00.000Z' } as never,
      'u1',
    );
    expect(
      (manager.create.mock.calls[1][1] as { issuedAt: Date }).issuedAt,
    ).toEqual(new Date('2026-12-01T08:00:00.000Z'));
  });

  it('create: không chọn chi nhánh → chi nhánh mặc định PQ', async () => {
    const { svc, manager } = make(null);
    await svc.create(undefined, { licensePlate: '30A-1' } as never, 'u1');
    expect(manager.create.mock.calls[0][1]).toMatchObject({
      branchId: 'PQ-ID',
      branchExternalId: null,
    });
  });

  it('create: trùng mã → 409', async () => {
    const { svc, manager } = make(null);
    manager.save.mockRejectedValueOnce({ code: '23505' });
    await expect(
      svc.create('B1', { licensePlate: 'x', caseCode: 'A' } as never, 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('create: chi nhánh không tồn tại → 400, không lưu', async () => {
    const { svc, manager } = make(null);
    manager.query.mockResolvedValueOnce([]);
    await expect(
      svc.create('B-x', { licensePlate: 'x' } as never, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('cách ly chi nhánh: có chọn chi nhánh thì where có branchId, không thấy → 404', async () => {
    const { svc, manager } = make(null);
    await expect(
      svc.update('B2', 'c1', { licensePlate: 'x' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    const where = (
      manager.findOne.mock.calls[0][1] as { where: Record<string, unknown> }
    ).where;
    expect(where).toMatchObject({
      id: 'c1',
      branchId: 'B2',
      isDeleted: false,
    });
    expect(where).not.toHaveProperty('branchExternalId');
  });

  it('không chọn chi nhánh: where không lọc chi nhánh', async () => {
    const { svc, manager } = make(owned(CaseOrigin.NATIVE));
    await svc.update(undefined, 'c1', { licensePlate: 'x' } as never);
    const where = (
      manager.findOne.mock.calls[0][1] as { where: Record<string, unknown> }
    ).where;
    expect(where).not.toHaveProperty('branchId');
    expect(where).not.toHaveProperty('branchExternalId');
  });

  it('update NATIVE: ghi field và thay dòng', async () => {
    const { svc, manager, lines } = make(owned(CaseOrigin.NATIVE));
    await svc.update('B1', 'c1', { licensePlate: 'N', services: [] } as never);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      expect.objectContaining({ licensePlate: 'N' }),
    );
    expect(lines.replaceAll).toHaveBeenCalled();
  });

  it('update SYNC: định danh → 400; field nguồn KGara ghi cột hiệu lực + overrides, không ghi ngược V1', async () => {
    const a = make(owned(CaseOrigin.KGARA_SYNC));
    await expect(
      a.svc.update('B1', 'c1', { caseCode: 'x' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(a.manager.update).not.toHaveBeenCalled();

    const b = make({
      ...owned(CaseOrigin.KGARA_SYNC),
      sourceSnapshot: { licensePlate: '30A-1' },
      overrides: {},
    });
    await b.svc.update('B1', 'c1', { licensePlate: '29B-2' } as never);
    expect(b.manager.update).toHaveBeenCalledTimes(1);
    expect(b.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { licensePlate: '29B-2', overrides: { licensePlate: true } },
    );
    expect(b.lines.replaceAll).not.toHaveBeenCalled();
  });

  it('update SYNC: sửa về đúng giá trị KGara thì bỏ dấu override', async () => {
    const c = make({
      ...owned(CaseOrigin.KGARA_SYNC),
      sourceSnapshot: { licensePlate: '30A-1' },
      overrides: { licensePlate: true },
    });
    await c.svc.update('B1', 'c1', { licensePlate: '30A-1' } as never);
    expect(c.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { licensePlate: '30A-1', overrides: {} },
    );
  });

  it('update xe tài khoản OJ: đổi phân loại khác OJ → 400, không ghi; sửa field khác vẫn được', async () => {
    const oj = {
      ...owned(CaseOrigin.KGARA_SYNC),
      accountKey: 'OJ',
      sourceSnapshot: {},
      overrides: {},
    };
    const a = make(oj);
    await expect(
      a.svc.update('B1', 'c1', { classification: 'BH' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(a.manager.update).not.toHaveBeenCalled();

    const b = make(oj);
    await b.svc.update('B1', 'c1', { licensePlate: '29B-2' } as never);
    expect(b.manager.update).toHaveBeenCalledTimes(1);
  });

  it('softDelete: đặt isDeleted cho cả xe NATIVE và xe sync', async () => {
    for (const origin of [CaseOrigin.NATIVE, CaseOrigin.KGARA_SYNC]) {
      const a = make(owned(origin));
      await a.svc.softDelete('B1', 'c1');
      expect(a.manager.update).toHaveBeenCalledWith(
        expect.anything(),
        { id: 'c1' },
        { isDeleted: true },
      );
    }
  });

  it('updateStatus: chuyển hợp lệ ok, không hợp lệ → 400, SYNC ghi đè ở v2', async () => {
    const ok = make(owned(CaseOrigin.NATIVE));
    await ok.svc.updateStatus('B1', 'c1', CaseStatus.QUOTED);
    expect(ok.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      expect.objectContaining({ status: 'QUOTED', kgaraStatusCode: 1 }),
    );
    const bad = make(owned(CaseOrigin.NATIVE));
    await expect(
      bad.svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED),
    ).rejects.toBeInstanceOf(BadRequestException);
    const sync = make({
      ...owned(CaseOrigin.KGARA_SYNC),
      sourceSnapshot: { status: 'INTAKE' },
      overrides: {},
    });
    await sync.svc.updateStatus('B1', 'c1', CaseStatus.QUOTED);
    expect(sync.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { status: 'QUOTED', overrides: { status: true } },
    );
  });

  it('updateStatus: hoàn thành kèm ghi chú sửa chữa thì ghi thẳng cột ở cả xe ERP và xe KGara; đổi trạng thái khác bỏ qua ghi chú', async () => {
    for (const origin of [CaseOrigin.NATIVE, CaseOrigin.KGARA_SYNC]) {
      const t = make({
        ...owned(origin, CaseStatus.IN_PROGRESS),
        sourceSnapshot: { status: 'IN_PROGRESS' },
        overrides: {},
      });
      await t.svc.updateStatus(
        'B1',
        'c1',
        CaseStatus.COMPLETED,
        'u1',
        undefined,
        '  Lần sau thay má phanh  ',
      );
      expect(t.manager.update).toHaveBeenCalledWith(
        expect.anything(),
        { id: 'c1' },
        { completionNote: 'Lần sau thay má phanh' },
      );
    }
    const blank = make(owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS));
    await blank.svc.updateStatus(
      'B1',
      'c1',
      CaseStatus.COMPLETED,
      'u1',
      undefined,
      '   ',
    );
    expect(blank.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { completionNote: null },
    );
    const other = make(owned(CaseOrigin.NATIVE));
    await other.svc.updateStatus(
      'B1',
      'c1',
      CaseStatus.QUOTED,
      'u1',
      undefined,
      'bỏ qua',
    );
    expect(other.manager.update).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ completionNote: expect.anything() }),
    );
  });

  it('updateStatus: xe ERP mở lại từ Hoàn thành bỏ completedAt cũ; xe KGara giữ giá trị nguồn', async () => {
    const native = make({
      ...owned(CaseOrigin.NATIVE),
      status: CaseStatus.COMPLETED,
      completedAt: new Date('2026-11-20T10:00:00.000Z'),
    });
    await native.svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS);
    expect(native.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      expect.objectContaining({ status: 'IN_PROGRESS', completedAt: null }),
    );
    const sync = make({
      ...owned(CaseOrigin.KGARA_SYNC),
      status: CaseStatus.COMPLETED,
      completedAt: new Date('2026-11-20T10:00:00.000Z'),
      sourceSnapshot: { status: 'COMPLETED' },
      overrides: {},
    });
    await sync.svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS);
    expect(sync.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { status: 'IN_PROGRESS', overrides: { status: true } },
    );
  });

  it('updateStatus: xe sync và xe NATIVE đều chặn lùi QUOTED → INTAKE; xe sync mở lại COMPLETED → IN_PROGRESS vẫn giữ trạng thái KGara', async () => {
    const syncBlocked = make({
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.QUOTED),
      kgaraStatusCode: 1,
      sourceSnapshot: { status: 'QUOTED' },
      overrides: {},
    });
    await expect(
      syncBlocked.svc.updateStatus('B1', 'c1', CaseStatus.INTAKE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(syncBlocked.manager.update).not.toHaveBeenCalled();

    const syncReopen = make({
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.COMPLETED),
      kgaraStatusCode: 3,
      sourceSnapshot: { status: 'COMPLETED' },
      overrides: {},
    });
    await syncReopen.svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS);
    const patch = syncReopen.manager.update.mock.calls[0][2] as Record<
      string,
      unknown
    >;
    expect(patch).toEqual({
      status: 'IN_PROGRESS',
      overrides: { status: true },
    });
    expect(patch).not.toHaveProperty('kgaraStatusCode');

    const native = make(owned(CaseOrigin.NATIVE, CaseStatus.QUOTED));
    await expect(
      native.svc.updateStatus('B1', 'c1', CaseStatus.INTAKE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(native.manager.update).not.toHaveBeenCalled();
  });

  it('updateStatus: đóng công đoạn đang mở và bỏ status nhỏ không thuộc status mới', async () => {
    const current = {
      ...owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS),
      progressStage: 'READY_FOR_DELIVERY',
    };
    const open = {
      id: 'log-1',
      startedAt: new Date('2020-01-01T00:00:00Z'),
    };
    const { svc, manager } = make(current);
    manager.findOne.mockImplementation((entity: { name: string }) =>
      Promise.resolve(entity.name === 'CaseProgressLogGarage' ? open : current),
    );
    await svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u9');
    const byTarget = (name: string) =>
      manager.update.mock.calls.filter(
        (c) => (c[0] as { name: string }).name === name,
      );
    const [closeCall] = byTarget('CaseProgressLogGarage');
    expect(closeCall[1]).toEqual({ id: 'log-1' });
    expect(closeCall[2]).toMatchObject({ updatedBy: 'u9' });
    expect((closeCall[2] as { endedAt: Date }).endedAt).toBeInstanceOf(Date);
    expect(byTarget('CaseGarage')).toContainEqual([
      expect.anything(),
      { id: 'c1' },
      { progressStage: null },
    ]);
  });

  it('updateStatus: status nhỏ vẫn hợp lệ hoặc không có công đoạn mở thì không đổi thêm', async () => {
    const current = {
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.INTAKE),
      progressStage: null,
      sourceSnapshot: {},
      overrides: {},
    };
    const { svc, manager } = make(current);
    manager.findOne.mockImplementation((entity: { name: string }) =>
      Promise.resolve(entity.name === 'CaseProgressLogGarage' ? null : current),
    );
    await svc.updateStatus('B1', 'c1', CaseStatus.QUOTED);
    expect(manager.update).toHaveBeenCalledTimes(1);
  });

  it('updateStatus: xe sync đổi về đúng trạng thái KGara thì bỏ dấu override', async () => {
    const sync = make({
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.INTAKE),
      sourceSnapshot: { status: 'QUOTED' },
      overrides: { status: true },
    });
    await sync.svc.updateStatus('B1', 'c1', CaseStatus.QUOTED);
    expect(sync.manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { status: 'QUOTED', overrides: {} },
    );
  });
});

describe('CaseCommandService: khách garage', () => {
  it('create có SĐT: tìm/tạo khách, ghi customerId, SĐT và mã khách lên phiếu', async () => {
    const { svc, manager, customers } = make(null);
    await svc.create(
      'B1',
      {
        licensePlate: '30A-1',
        customerName: 'An',
        customerPhone: '84912345678',
      } as never,
      'u1',
    );
    expect(customers.resolve).toHaveBeenCalledWith(expect.anything(), {
      phone: '84912345678',
      name: 'An',
      actorId: 'u1',
      expectedId: undefined,
    });
    expect(manager.create.mock.calls[0][1]).toMatchObject({
      customerId: 'g1',
      customerPhone: '84912345678',
      customerCode: 'KHG-0001',
      customerName: 'An',
    });
  });

  it('create không có SĐT (luồng nội bộ): không tạo khách', async () => {
    const { svc, customers } = make(null);
    await svc.create('B1', { licensePlate: '30A-1' } as never, 'u1');
    expect(customers.resolve).not.toHaveBeenCalled();
  });

  it('update đổi SĐT: ghi khách rồi nối với phiếu tiếp nhận của RO', async () => {
    const { svc, manager, customers } = make({
      ...owned(CaseOrigin.NATIVE),
      customerName: 'Tên trên phiếu',
    });
    await svc.update('B1', 'c1', { customerPhone: '84912345678' } as never);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      expect.objectContaining({ customerId: 'g1', customerCode: 'KHG-0001' }),
    );
    expect(customers.linkCase).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      expect.objectContaining({ id: 'g1' }),
    );
  });

  it('update phiếu KGara: gắn khách được nhưng không ghi đè mã khách KGara', async () => {
    const { svc, manager } = make({
      ...owned(CaseOrigin.KGARA_SYNC),
      customerName: 'KH KGara',
      sourceSnapshot: {},
      overrides: {},
    });
    await svc.update('B1', 'c1', { customerPhone: '84912345678' } as never);
    const written = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(written).toMatchObject({
      customerId: 'g1',
      customerPhone: '84912345678',
    });
    expect(written).not.toHaveProperty('customerCode');
  });

  it('update xóa trống SĐT → 400', async () => {
    const { svc } = make(owned(CaseOrigin.NATIVE));
    await expect(
      svc.update('B1', 'c1', { customerPhone: '' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('CaseCommandService: đổi trạng thái thì tính lại tiền', () => {
  it('phiếu đồng bộ: tính lại từ nguồn KGara sau khi ghi status, cùng transaction', async () => {
    const { svc, manager, lines, projector } = make({
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.IN_PROGRESS),
      sourceSnapshot: { status: CaseStatus.IN_PROGRESS },
      overrides: {},
    });
    await svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1');
    expect(projector.recomputeAmounts).toHaveBeenCalledWith(manager, 'c1');
    expect(manager.update.mock.invocationCallOrder[0]).toBeLessThan(
      projector.recomputeAmounts.mock.invocationCallOrder[0],
    );
    expect(lines.recompute).not.toHaveBeenCalled();
  });

  it('phiếu nhập tay: tính lại từ dòng', async () => {
    const { svc, manager, lines, projector } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.INTAKE),
    );
    await svc.updateStatus('B1', 'c1', CaseStatus.CANCELLED, 'u1');
    expect(lines.recompute).toHaveBeenCalledWith(manager, 'c1');
    expect(projector.recomputeAmounts).not.toHaveBeenCalled();
  });

  it('tính lại lỗi thì lệnh đổi trạng thái lỗi theo (transaction rollback)', async () => {
    const { svc, projector } = make({
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.IN_PROGRESS),
      sourceSnapshot: {},
      overrides: {},
    });
    projector.recomputeAmounts.mockRejectedValueOnce(new ConflictException());
    await expect(
      svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('CaseCommandService: đầu phiếu báo giá (quote)', () => {
  it('create có quote, không có dòng: lưu quote_detail rồi tính lại số tự tính', async () => {
    const { svc, manager, lines } = make(null);
    await svc.create(
      'B1',
      {
        licensePlate: '30A-1',
        quote: { driverName: 'An', isInsuranceVehicle: true },
      } as never,
      'u1',
    );
    const created = manager.create.mock.calls[0][1] as Record<string, unknown>;
    expect(created.quote).toBeUndefined();
    expect(created.quoteDetail).toMatchObject({
      driverName: 'An',
      isInsuranceVehicle: true,
    });
    expect(lines.recompute).toHaveBeenCalledWith(manager, 'c1', true);
  });

  it('create không có quote: quote_detail null, không tính lại thêm', async () => {
    const { svc, manager, lines } = make(null);
    await svc.create('B1', { licensePlate: '30A-1' } as never, 'u1');
    expect(
      (manager.create.mock.calls[0][1] as Record<string, unknown>).quoteDetail,
    ).toBeNull();
    expect(lines.recompute).not.toHaveBeenCalled();
  });

  it('update NATIVE: gộp quote vào bản đang lưu và tính lại', async () => {
    const { svc, manager, lines } = make({
      ...owned(CaseOrigin.NATIVE),
      quoteDetail: { driverName: 'An', taxCode: '031' },
    });
    await svc.update('B1', 'c1', {
      quote: { taxCode: null, odometerKm: 1200 },
    } as never);
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch.quote).toBeUndefined();
    expect(patch.quoteDetail).toMatchObject({
      driverName: 'An',
      taxCode: null,
      odometerKm: 1200,
    });
    expect(lines.recompute).toHaveBeenCalledWith(manager, 'c1', true);
  });

  it('update NATIVE: quote null xóa cả nhóm', async () => {
    const { svc, manager } = make({
      ...owned(CaseOrigin.NATIVE),
      quoteDetail: { driverName: 'An' },
    });
    await svc.update('B1', 'c1', { quote: null } as never);
    expect(manager.update.mock.calls[0][2]).toMatchObject({
      quoteDetail: null,
    });
  });

  it('update NATIVE không gửi quote: không đụng quote_detail', async () => {
    const { svc, manager, lines } = make(owned(CaseOrigin.NATIVE));
    await svc.update('B1', 'c1', { licensePlate: 'N' } as never);
    expect(manager.update.mock.calls[0][2]).not.toHaveProperty('quoteDetail');
    expect(lines.recompute).not.toHaveBeenCalled();
  });

  it('update phiếu KGara gửi quote → gộp quoteDetail và đánh dấu overrides.quoteDetail', async () => {
    const { svc, manager } = make({
      ...owned(CaseOrigin.KGARA_SYNC),
      quoteDetail: { driverName: 'An', insurerCommissionAmount: 100000 },
      sourceSnapshot: {
        quoteDetail: { driverName: 'An', insurerCommissionAmount: 100000 },
      },
      overrides: {},
    });
    await svc.update('B1', 'c1', {
      quote: { assessorName: 'Binh', brokerCommissionAmount: 50000 },
    } as never);
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch.quote).toBeUndefined();
    expect(patch.quoteDetail).toMatchObject({
      driverName: 'An',
      insurerCommissionAmount: 100000,
      assessorName: 'Binh',
      brokerCommissionAmount: 50000,
    });
    expect(patch.overrides).toMatchObject({ quoteDetail: true });
    // Hoa hồng, tên người: không đụng tổng tiền.
    expect(manager.update).toHaveBeenCalledTimes(1);
  });

  describe('phiếu KGara đổi chiết khấu, bảo hiểm', () => {
    const synced = (status: CaseStatus) => ({
      ...owned(CaseOrigin.KGARA_SYNC, status),
      quoteDetail: { isInsuranceVehicle: false, wantsInvoice: true },
      sourceSnapshot: {},
      overrides: {},
    });
    const setup = (status: CaseStatus) => {
      const made = make(synced(status));
      Object.assign(made.manager, {
        find: jest
          .fn()
          .mockResolvedValue([
            { amountBeforeTax: '1000.00', amountWithTax: '1080.00' },
          ]),
      });
      made.manager.findOneOrFail.mockResolvedValue(synced(status));
      const refreshCaseDebts = jest.fn();
      Object.assign(made.debts, { refreshCaseDebts });
      return { ...made, refreshCaseDebts };
    };
    const patch = { quote: { discountRate: 10 } } as never;

    it('tính lại tổng từ dòng rồi đã thu/còn thu, cùng transaction', async () => {
      const { svc, manager, projector, refreshCaseDebts } = setup(
        CaseStatus.IN_PROGRESS,
      );
      await svc.update('B1', 'c1', patch);
      const totals = manager.update.mock.calls[1][2] as Record<string, unknown>;
      expect(totals).toHaveProperty('totalAmountWithTax');
      expect(totals).toHaveProperty('insurerReceivableAmount');
      expect(projector.recomputeAmounts).toHaveBeenCalledWith(manager, 'c1');
      expect(refreshCaseDebts).not.toHaveBeenCalled();
    });

    it('đã Hoàn thành: dựng lại sổ nợ; có transaction ngoài thì để người gọi làm', async () => {
      const own = setup(CaseStatus.COMPLETED);
      await own.svc.update('B1', 'c1', patch);
      expect(own.refreshCaseDebts).toHaveBeenCalledWith('c1');

      const outer = setup(CaseStatus.COMPLETED);
      await outer.svc.update('B1', 'c1', patch, outer.manager as never);
      expect(outer.refreshCaseDebts).not.toHaveBeenCalled();
    });
  });
});

describe('CaseCommandService: sổ nợ phiếu V2 (NATIVE)', () => {
  it('vào Hoàn thành: làm lại sổ nợ sau khi tính lại tiền, cùng transaction', async () => {
    const { svc, manager, lines, debts } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS),
    );
    await svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1');
    expect(debts.syncCase).toHaveBeenCalledWith(manager, 'c1', 'u1');
    expect(lines.recompute.mock.invocationCallOrder[0]).toBeLessThan(
      debts.syncCase.mock.invocationCallOrder[0],
    );
  });

  it('rời Hoàn thành (mở lại về Đang làm): làm lại sổ nợ', async () => {
    const { svc, debts } = make(owned(CaseOrigin.NATIVE, CaseStatus.COMPLETED));
    await svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS, 'u1');
    expect(debts.syncCase).toHaveBeenCalledTimes(1);
  });

  it('đổi trạng thái không dính Hoàn thành: không đụng sổ nợ', async () => {
    const { svc, debts } = make(owned(CaseOrigin.NATIVE, CaseStatus.INTAKE));
    await svc.updateStatus('B1', 'c1', CaseStatus.CANCELLED, 'u1');
    expect(debts.syncCase).not.toHaveBeenCalled();
  });

  it('sổ nợ lỗi thì đổi trạng thái lỗi theo (rollback)', async () => {
    const { svc, debts } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS),
    );
    debts.syncCase.mockRejectedValueOnce(new ConflictException());
    await expect(
      svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('phiếu KGara: không đi đường sổ nợ V2', async () => {
    const { svc, debts } = make({
      ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.IN_PROGRESS),
      sourceSnapshot: {},
      overrides: {},
    });
    await svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1');
    expect(debts.syncCase).not.toHaveBeenCalled();
  });

  it('sửa khách/biển số khi đã Hoàn thành: làm lại sổ nợ', async () => {
    const { svc, manager, debts } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.COMPLETED),
    );
    await svc.update('B1', 'c1', { licensePlate: '30A-2' } as never);
    expect(debts.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
  });

  it('sửa khi chưa Hoàn thành: không đụng sổ nợ', async () => {
    const { svc, debts } = make(owned(CaseOrigin.NATIVE, CaseStatus.QUOTED));
    await svc.update('B1', 'c1', { licensePlate: '30A-2' } as never);
    expect(debts.syncCase).not.toHaveBeenCalled();
  });

  it('sửa báo giá khi đã Hoàn thành và có phiếu thu trừ nợ → 400, không ghi', async () => {
    const { svc, manager, debts } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.COMPLETED),
    );
    debts.hasLiveAllocations.mockResolvedValue(true);
    await expect(
      svc.update('B1', 'c1', { services: [] } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('sửa báo giá khi đã Hoàn thành, chưa có phiếu thu: cho sửa và làm lại sổ nợ', async () => {
    const { svc, lines, debts } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.COMPLETED),
    );
    await svc.update('B1', 'c1', { services: [] } as never);
    expect(lines.replaceAll).toHaveBeenCalled();
    expect(debts.syncCase).toHaveBeenCalledTimes(1);
  });

  it('xóa mềm: làm lại sổ nợ trong transaction', async () => {
    const { svc, manager, debts } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.COMPLETED),
    );
    await svc.softDelete('B1', 'c1');
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      { isDeleted: true },
    );
    expect(debts.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
  });
});

describe('CaseCommandService: trừ kho theo phiếu dịch vụ (stock)', () => {
  const stockPort = (enabled: Date | null = new Date('2026-12-01')) => ({
    enabledFrom: jest.fn(() => enabled),
    syncCase: jest.fn(),
    findByCase: jest.fn(),
  });

  it('stock: đổi trạng thái gọi cổng kho sau khi ghi status, cùng transaction, kèm người thao tác', async () => {
    const stock = stockPort();
    const { svc, manager } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.QUOTED),
      stock,
    );
    await svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS, 'u1');
    expect(stock.syncCase).toHaveBeenCalledWith(manager, 'c1', 'u1');
    expect(manager.update.mock.invocationCallOrder[0]).toBeLessThan(
      stock.syncCase.mock.invocationCallOrder[0],
    );
  });

  it('stock: phiếu KGara đổi trạng thái qua V2 cũng đi cổng kho', async () => {
    const stock = stockPort();
    const { svc } = make(
      {
        ...owned(CaseOrigin.KGARA_SYNC, CaseStatus.QUOTED),
        sourceSnapshot: {},
        overrides: {},
      },
      stock,
    );
    await svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS, 'u1');
    expect(stock.syncCase).toHaveBeenCalledTimes(1);
  });

  it('stock: chưa đặt ngày bật thì không gọi cổng kho', async () => {
    const stock = stockPort(null);
    const { svc } = make(owned(CaseOrigin.NATIVE, CaseStatus.QUOTED), stock);
    await svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS, 'u1');
    await svc.softDelete('B1', 'c1');
    expect(stock.syncCase).not.toHaveBeenCalled();
  });

  it('stock: không có provider kho thì lệnh vẫn chạy như cũ', async () => {
    const { svc } = make(owned(CaseOrigin.NATIVE, CaseStatus.QUOTED));
    await expect(
      svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS, 'u1'),
    ).resolves.toBeDefined();
  });

  it('stock: cổng kho lỗi thì đổi trạng thái lỗi theo (rollback)', async () => {
    const stock = stockPort();
    stock.syncCase.mockRejectedValueOnce(new ConflictException());
    const { svc } = make(owned(CaseOrigin.NATIVE, CaseStatus.QUOTED), stock);
    await expect(
      svc.updateStatus('B1', 'c1', CaseStatus.IN_PROGRESS, 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('stock: sửa phiếu có gửi dòng thì khớp lại phiếu xuất; không gửi dòng thì thôi', async () => {
    const stock = stockPort();
    const { svc, manager } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS),
      stock,
    );
    await svc.update('B1', 'c1', { licensePlate: '30A-2' } as never);
    expect(stock.syncCase).not.toHaveBeenCalled();
    await svc.update('B1', 'c1', { services: [] } as never);
    expect(stock.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
  });

  it('stock: xóa mềm phiếu gọi cổng kho để hoàn kho', async () => {
    const stock = stockPort();
    const { svc, manager } = make(
      owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS),
      stock,
    );
    await svc.softDelete('B1', 'c1');
    expect(stock.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
  });
});

describe('CaseCommandService: chế độ xuất hóa đơn theo hạng mục riêng', () => {
  const setup = (
    invoiceLines: Array<{ amountWithTax: string }>,
    separateInvoiceLines = true,
  ) => {
    const header = {
      ...owned(CaseOrigin.NATIVE, CaseStatus.IN_PROGRESS),
      separateInvoiceLines,
      totalAmountWithTax: '1080000.00',
    };
    const t = make(header);
    t.manager.findOneOrFail.mockResolvedValue(header);
    (t.manager as Record<string, unknown>).find = jest
      .fn()
      .mockResolvedValue(invoiceLines);
    return t;
  };

  it('bật mà chưa có dòng hóa đơn thì không cho Hoàn thành', async () => {
    const { svc } = setup([]);
    await expect(
      svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1'),
    ).rejects.toThrow('chưa có dòng hóa đơn');
  });

  it('bật mà tổng dòng hóa đơn lệch tổng phiếu thì 400 kèm số chênh', async () => {
    const { svc } = setup([{ amountWithTax: '1000000.00' }]);
    await expect(
      svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('bật và tổng khớp thì Hoàn thành bình thường', async () => {
    const { svc, manager } = setup([
      { amountWithTax: '1000000.00' },
      { amountWithTax: '80000.00' },
    ]);
    await svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1');
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'c1' },
      expect.objectContaining({ status: CaseStatus.COMPLETED }),
    );
  });

  it('chế độ tắt hoặc chuyển trạng thái khác thì không kiểm dòng hóa đơn', async () => {
    const off = setup([], false);
    await off.svc.updateStatus('B1', 'c1', CaseStatus.COMPLETED, 'u1');
    const other = setup([]);
    await other.svc.updateStatus('B1', 'c1', CaseStatus.CANCELLED, 'u1');
    expect(
      (other.manager as unknown as { find: jest.Mock }).find,
    ).not.toHaveBeenCalled();
  });
});
