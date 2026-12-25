import { BadRequestException } from '@nestjs/common';

import { InventoryMovementsGarageIssue } from '../entities/inventory-movements-garage-issue.entity';
import { GarageCaseStockIssueService } from './garage-case-stock-issue.service';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const CREATOR = '22222222-2222-4222-8222-222222222222';
const BRANCH = '44444444-4444-4444-8444-444444444444';
const CASE_ID = '33333333-3333-4333-8333-333333333333';

type Issue = {
  id: string;
  voucherNo: string;
  status: string;
  createdBy: string | null;
  extraData: Record<string, unknown>;
  branchId?: string;
  warehouseId?: string | null;
};

interface Setup {
  caseStatus?: string;
  caseDeleted?: boolean;
  lines?: Array<Record<string, unknown>>;
  existing?: Partial<Issue> | null;
  existingLines?: Array<{ itemCode: string; qty: string }>;
  onHand?: Record<string, number>;
  /** Tồn ở kho hàng lỗi: không cấp cho phiếu dịch vụ. */
  defect?: Record<string, number>;
  unknown?: string[];
  canonical?: Record<string, string>;
  postError?: Error;
}

const MAIN = 'aaaaaaaa-0000-4000-8000-000000000001';
const WORKSHOP = 'aaaaaaaa-0000-4000-8000-000000000002';
const DEFECT = 'aaaaaaaa-0000-4000-8000-000000000003';
const WAREHOUSES = [
  { id: WORKSHOP, purpose: 'WORKSHOP', isDefault: false },
  { id: MAIN, purpose: 'MAIN', isDefault: true },
  { id: DEFECT, purpose: 'DEFECT', isDefault: false },
  { id: 'transit', purpose: 'TRANSIT', isDefault: false },
];

const partLine = (code: string, quantity: number, type = 'PT') => ({
  product_code: code,
  product_name: `Tên ${code}`,
  description: null,
  unit_name: 'Cái',
  quantity: String(quantity),
  product_type_code: type,
  external_deleted_at: null,
  overrides: {},
});

function build(setup: Setup = {}) {
  const state: { issue: Issue | null } = {
    issue: setup.existing
      ? {
          id: 'old',
          voucherNo: 'GSI-20261221-001',
          status: 'POSTED',
          createdBy: CREATOR,
          extraData: {},
          ...setup.existing,
        }
      : null,
  };
  const onHand = setup.onHand ?? { 'PT-000001': 10, 'PT-000002': 10 };
  const manager = {
    query: jest.fn(async (sql: string): Promise<unknown[]> => {
      if (sql.includes('"garage_warehouses"')) return WAREHOUSES;
      if (sql.includes('"garage_stock_warehouse_balances"')) {
        const rowsOf = (warehouseId: string, stock: Record<string, number>) =>
          Object.entries(stock).map(([itemCode, qty]) => ({
            warehouseId,
            itemCode,
            qty,
          }));
        return [...rowsOf(MAIN, onHand), ...rowsOf(DEFECT, setup.defect ?? {})];
      }
      return sql.includes('"cases_garage"')
        ? [
            {
              id: CASE_ID,
              case_code: 'GR-PDV-001',
              status: setup.caseStatus ?? 'IN_PROGRESS',
              is_deleted: setup.caseDeleted ?? false,
              external_deleted_at: null,
              created_at: new Date('2026-12-22T03:00:00Z'),
              customer_name: 'Anh Ba',
              branch_id: BRANCH,
            },
          ]
        : (setup.lines ?? [partLine('PT-000001', 2)]);
    }),
    findOne: jest.fn(async (entity: unknown) =>
      entity === InventoryMovementsGarageIssue ? state.issue : null,
    ),
    find: jest.fn(
      async () => setup.existingLines ?? [{ itemCode: 'PT-000001', qty: '2' }],
    ),
    transaction: jest.fn(async (work: (m: unknown) => unknown) =>
      work('savepoint'),
    ),
  };
  const command = {
    createDraft: jest.fn(async (_actor: unknown, data: any) => {
      state.issue = {
        id: 'new',
        voucherNo: data.voucherNo,
        status: 'DRAFT',
        createdBy: null,
        extraData: data.extraData,
      };
      return state.issue;
    }),
    updateDraft: jest.fn(async (_id: string, data: any) => {
      const pending = data.extraData?.pending;
      state.issue!.extraData = pending ? { pending } : {};
    }),
    softDelete: jest.fn(async () => {
      state.issue = null;
    }),
    transition: jest.fn(
      async (
        _id: string,
        action: string,
        _actor?: unknown,
        _reason?: string,
        _outer?: unknown,
      ) => {
        if (action === 'post' && setup.postError) throw setup.postError;
        if (action === 'cancel') state.issue = null;
        else state.issue!.status = 'POSTED';
      },
    ),
  };
  const query = { nextVoucherNo: jest.fn(async () => 'GSI-20261222-001') };
  const catalog = {
    match: jest.fn(async (lines: Array<{ itemCode: string }>) =>
      lines.map((line) =>
        setup.unknown?.includes(line.itemCode)
          ? { status: 'NEW' }
          : {
              status: 'MATCHED',
              item: {
                itemCode: setup.canonical?.[line.itemCode] ?? line.itemCode,
                itemName: `Danh mục ${line.itemCode}`,
                unit: 'Cái',
              },
            },
      ),
    ),
  };
  const bus = { publish: jest.fn() };
  const service = new GarageCaseStockIssueService(
    { manager } as never,
    command as never,
    query as never,
    catalog as never,
    bus as never,
  );
  const sync = (
    actorId: string | null = ACTOR,
    options?: { warehouseId?: string | null },
  ) => service.syncCase(manager as never, CASE_ID, actorId, options);
  return { service, sync, manager, command, query, catalog, state, bus };
}

describe('GarageCaseStockIssueService.syncCase', () => {
  const ENV = 'GARAGE_CASE_STOCK_ISSUE_FROM';
  beforeEach(() => {
    process.env[ENV] = '2026-12-21';
  });
  afterAll(() => {
    delete process.env[ENV];
  });

  it('chưa đặt ngày bật: không đọc DB, không đụng phiếu xuất', async () => {
    delete process.env[ENV];
    const { sync, manager, command } = build();
    expect(await sync()).toEqual({ action: 'NONE', issue: null });
    expect(manager.query).not.toHaveBeenCalled();
    expect(command.createDraft).not.toHaveBeenCalled();
  });

  it('hàng chỉ có ở kho hàng lỗi: ở nháp, báo còn ở kho khác', async () => {
    const { sync, command } = build({
      onHand: { 'PT-000001': 1 },
      defect: { 'PT-000001': 5 },
    });
    const result = await sync();
    expect(command.transition).not.toHaveBeenCalled();
    expect(result.issue).toMatchObject({
      pendingReason: 'STOCK_IN_OTHER_WAREHOUSE',
      pendingItemCodes: ['PT-000001'],
    });
  });

  it('đổi kho khi dòng không đổi: thay phiếu đã ghi sổ bằng phiếu lấy ở kho vừa chọn', async () => {
    const { sync, command } = build({
      existing: { branchId: BRANCH },
      defect: { 'PT-000001': 5 },
    });
    const result = await sync(ACTOR, { warehouseId: DEFECT });
    expect(result.action).toBe('REPLACE');
    expect(command.transition.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['old', 'cancel'],
      ['new', 'post'],
    ]);
    expect(command.createDraft.mock.calls[0][1]).toMatchObject({
      warehouseId: DEFECT,
    });
  });

  it('sửa dòng sau khi đã chọn kho: phiếu mới giữ kho đó, kho ngừng dùng thì về mặc định', async () => {
    for (const [chosen, kept] of [
      [MAIN, MAIN],
      ['bbbbbbbb-0000-4000-8000-000000000009', null],
    ]) {
      const { sync, command } = build({
        existing: { warehouseId: chosen },
        lines: [partLine('PT-000001', 3)],
      });
      await sync();
      expect(command.createDraft.mock.calls[0][1].warehouseId).toBe(kept);
    }
  });

  it('đủ tồn: tạo phiếu xuất gắn phiếu dịch vụ ở chi nhánh của phiếu rồi ghi sổ trong savepoint', async () => {
    const { sync, manager, command, query } = build({
      lines: [partLine('PT-000001', 2), partLine('PT-000001', 1)],
    });
    const result = await sync();
    expect(query.nextVoucherNo).toHaveBeenCalledWith(
      expect.any(Date),
      'savepoint',
    );
    expect(command.createDraft).toHaveBeenCalledWith(
      { id: ACTOR, roles: [] },
      expect.objectContaining({
        voucherNo: 'GSI-20261222-001',
        branchId: BRANCH,
        sourceType: 'GARAGE_CASE',
        sourceId: CASE_ID,
        partnerName: 'Anh Ba',
        extraData: {},
        lines: [expect.objectContaining({ itemCode: 'PT-000001', qty: 3 })],
      }),
      'savepoint',
    );
    expect(command.transition).toHaveBeenCalledWith(
      'new',
      'post',
      { id: ACTOR, roles: [] },
      null,
      'savepoint',
    );
    expect(result).toEqual({
      action: 'CREATE',
      issue: expect.objectContaining({
        id: 'new',
        status: 'POSTED',
        pendingReason: null,
      }),
    });
  });

  it('thiếu tồn: phiếu xuất ở nháp kèm lý do, không ghi sổ, không ném lỗi', async () => {
    const { sync, command } = build({ onHand: { 'PT-000001': 1 } });
    const result = await sync();
    expect(command.createDraft).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        extraData: {
          pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: ['PT-000001'] },
        },
      }),
      expect.anything(),
    );
    expect(command.transition).not.toHaveBeenCalled();
    expect(result.issue).toMatchObject({
      status: 'DRAFT',
      pendingReason: 'INSUFFICIENT_STOCK',
      pendingItemCodes: ['PT-000001'],
    });
  });

  it('mã chưa có trong danh mục: ở nháp với lý do riêng, không tự tạo mã', async () => {
    const { sync, command, catalog } = build({
      lines: [partLine('HH-000052', 1)],
      unknown: ['HH-000052'],
    });
    const result = await sync();
    expect(catalog.match).toHaveBeenCalledWith(
      expect.any(Array),
      expect.anything(),
      { nameFallback: 'whenNoCode' },
    );
    expect(command.transition).not.toHaveBeenCalled();
    expect(result.issue).toMatchObject({
      pendingReason: 'ITEM_NOT_IN_CATALOG',
      pendingItemCodes: ['HH-000052'],
    });
  });

  it('ghi dòng phiếu xuất theo mã chuẩn của danh mục', async () => {
    const { sync, command } = build({
      lines: [partLine('pt-1', 2)],
      canonical: { 'pt-1': 'PT-000001' },
    });
    await sync();
    expect(command.createDraft.mock.calls[0][1].lines).toEqual([
      expect.objectContaining({ itemCode: 'PT-000001', qty: 2 }),
    ]);
  });

  it('sổ kho từ chối lúc ghi sổ: giữ nháp, ghi lý do thiếu tồn', async () => {
    const { sync, command } = build({
      postError: new BadRequestException('Tồn kho không đủ'),
    });
    const result = await sync();
    expect(command.updateDraft).toHaveBeenCalledWith(
      'new',
      {
        extraData: { pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: [] } },
      },
      expect.anything(),
    );
    expect(result.issue).toMatchObject({ status: 'DRAFT' });
  });

  it('lỗi khác lúc ghi sổ thì ném ra để rollback lệnh', async () => {
    const { sync } = build({ postError: new Error('mất kết nối') });
    await expect(sync()).rejects.toThrow('mất kết nối');
  });

  it('chạy lại khi phiếu không đổi: không sinh trùng', async () => {
    const { sync, command } = build({ existing: {} });
    const result = await sync();
    expect(result).toEqual({
      action: 'NONE',
      issue: expect.objectContaining({ id: 'old', status: 'POSTED' }),
    });
    expect(command.createDraft).not.toHaveBeenCalled();
    expect(command.transition).not.toHaveBeenCalled();
  });

  it('sửa dòng khi phiếu xuất đã ghi sổ: hủy phiếu cũ (đảo sổ) rồi tạo phiếu mới', async () => {
    const { sync, command } = build({
      existing: {},
      lines: [partLine('PT-000001', 3)],
    });
    const result = await sync();
    expect(command.transition.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['old', 'cancel'],
      ['new', 'post'],
    ]);
    expect(command.transition.mock.calls[0][3]).toBe(
      'Theo phiếu dịch vụ GR-PDV-001',
    );
    expect(result.action).toBe('REPLACE');
  });

  it('thay phiếu đã ghi sổ: hoàn kho phiếu cũ trước khi kiểm tồn cho phiếu mới', async () => {
    const { sync, command, manager } = build({
      existing: {},
      lines: [partLine('PT-000001', 3)],
    });
    await sync();
    const cancelOrder = command.transition.mock.invocationCallOrder[0];
    const balanceCall = manager.query.mock.calls.findIndex(([sql]) =>
      sql.includes('"garage_stock_warehouse_balances"'),
    );
    expect(manager.query.mock.invocationCallOrder[balanceCall]).toBeGreaterThan(
      cancelOrder,
    );
  });

  it('phiếu nháp chờ, dòng không đổi, nay đủ tồn: bỏ lý do chờ rồi ghi sổ', async () => {
    const { sync, command, manager } = build({
      existing: {
        status: 'DRAFT',
        extraData: {
          pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: ['PT-000001'] },
        },
      },
    });
    const result = await sync();
    expect(command.createDraft).not.toHaveBeenCalled();
    expect(command.updateDraft).toHaveBeenCalledWith(
      'old',
      expect.objectContaining({ extraData: { pending: null } }),
      manager,
    );
    expect(result).toEqual({
      action: 'RETRY',
      issue: expect.objectContaining({
        id: 'old',
        status: 'POSTED',
        pendingReason: null,
      }),
    });
  });

  it('phiếu nháp chờ mà vẫn thiếu tồn: ở lại nháp, không ghi sổ', async () => {
    const { sync, command } = build({
      existing: { status: 'DRAFT' },
      onHand: { 'PT-000001': 1 },
    });
    const result = await sync();
    expect(command.transition).not.toHaveBeenCalled();
    expect(result.issue).toMatchObject({
      status: 'DRAFT',
      pendingReason: 'INSUFFICIENT_STOCK',
    });
  });

  it('trùng số phiếu: lấy số lại trong savepoint mới, lệnh phiếu dịch vụ không hỏng', async () => {
    const { sync, command, query } = build();
    command.createDraft.mockRejectedValueOnce({
      driverError: {
        code: '23505',
        constraint: 'ux_garage_stock_issues_voucher_no',
      },
    });
    const result = await sync();
    expect(query.nextVoucherNo).toHaveBeenCalledTimes(2);
    expect(command.createDraft).toHaveBeenCalledTimes(2);
    expect(result.issue).toMatchObject({ id: 'new', status: 'POSTED' });
  });

  it('lỗi unique khác (đã có phiếu sống của nguồn) thì ném ra, không thử lại', async () => {
    const { sync, command } = build();
    const conflict = {
      driverError: {
        code: '23505',
        constraint: 'ux_garage_stock_issues_source',
      },
    };
    command.createDraft.mockRejectedValueOnce(conflict);
    await expect(sync()).rejects.toBe(conflict);
    expect(command.createDraft).toHaveBeenCalledTimes(1);
  });

  it('sửa dòng khi phiếu xuất còn nháp: thay dòng trên chính phiếu đó, xóa lý do cũ rồi ghi sổ', async () => {
    const { sync, command, manager } = build({
      existing: {
        status: 'DRAFT',
        extraData: {
          pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: ['PT-000001'] },
        },
      },
      existingLines: [{ itemCode: 'PT-000001', qty: '20' }],
    });
    await sync();
    expect(command.createDraft).not.toHaveBeenCalled();
    expect(command.updateDraft).toHaveBeenCalledWith(
      'old',
      {
        branchId: BRANCH,
        warehouseId: null,
        lines: [expect.objectContaining({ itemCode: 'PT-000001', qty: 2 })],
        extraData: { pending: null },
      },
      manager,
    );
    expect(command.transition).toHaveBeenCalledWith(
      'old',
      'post',
      expect.anything(),
      null,
      'savepoint',
    );
  });

  it('hủy phiếu dịch vụ: phiếu xuất đã ghi sổ bị hủy để hoàn kho', async () => {
    const { sync, command, manager } = build({
      caseStatus: 'CANCELLED',
      existing: {},
    });
    expect(await sync()).toEqual({ action: 'CANCEL', issue: null });
    expect(command.transition).toHaveBeenCalledWith(
      'old',
      'cancel',
      { id: ACTOR, roles: [] },
      'Theo phiếu dịch vụ GR-PDV-001',
      manager,
    );
  });

  it('hủy phiếu dịch vụ: phiếu xuất còn nháp thì xóa mềm', async () => {
    const { sync, command, manager } = build({
      caseDeleted: true,
      existing: { status: 'DRAFT' },
    });
    await sync();
    expect(command.softDelete).toHaveBeenCalledWith('old', manager);
    expect(command.transition).not.toHaveBeenCalled();
  });

  it('lệnh không có người thao tác: dùng người tạo phiếu xuất để ghi nhật ký hủy', async () => {
    const { sync, command } = build({ caseStatus: 'CANCELLED', existing: {} });
    await sync(null);
    expect(command.transition.mock.calls[0][2]).toEqual({
      id: CREATOR,
      roles: [],
    });
  });

  it('lệnh không có người thao tác và chưa có phiếu xuất: tạo nháp, không ghi sổ', async () => {
    const { sync, command } = build();
    const result = await sync('');
    expect(command.createDraft.mock.calls[0][0]).toEqual({
      id: null,
      roles: [],
    });
    expect(command.transition).not.toHaveBeenCalled();
    expect(result.issue).toMatchObject({
      status: 'DRAFT',
      pendingReason: null,
    });
  });

  it('phiếu chỉ có dòng dịch vụ: không tạo phiếu xuất, không tra danh mục', async () => {
    const { sync, command, catalog } = build({
      lines: [partLine('DV-01', 1, 'DV')],
    });
    expect((await sync()).action).toBe('NONE');
    expect(catalog.match).not.toHaveBeenCalled();
    expect(command.createDraft).not.toHaveBeenCalled();
  });
});

describe('GarageCaseStockIssueService.findByCase', () => {
  it('trả phiếu xuất liên kết kèm lý do chờ, không có thì null', async () => {
    const withIssue = build({
      existing: {
        status: 'DRAFT',
        extraData: {
          pending: { reason: 'ITEM_NOT_IN_CATALOG', itemCodes: ['HH-1'] },
        },
      },
    });
    expect(await withIssue.service.findByCase(CASE_ID)).toEqual({
      id: 'old',
      voucherNo: 'GSI-20261221-001',
      status: 'DRAFT',
      pendingReason: 'ITEM_NOT_IN_CATALOG',
      pendingItemCodes: ['HH-1'],
    });
    expect(await build().service.findByCase(CASE_ID)).toBeNull();
  });
});

describe('GarageCaseStockIssueService.publishChanged', () => {
  const make = (rows: { id: string }[]) => {
    const dataSource = { query: jest.fn().mockResolvedValue(rows) };
    const bus = { publish: jest.fn() };
    const service = new GarageCaseStockIssueService(
      dataSource as never,
      {} as never,
      {} as never,
      {} as never,
      bus as never,
    );
    return { service, dataSource, bus };
  };

  it('báo mọi phiếu xuất của phiếu dịch vụ (kể cả đã hủy) cho nhóm STOCK', async () => {
    const { service, dataSource, bus } = make([{ id: 'i1' }, { id: 'i2' }]);
    await service.publishChanged(CASE_ID, ACTOR);
    expect(dataSource.query.mock.calls[0][1]).toEqual(['GARAGE_CASE', CASE_ID]);
    expect(dataSource.query.mock.calls[0][0]).not.toContain('CANCELLED');
    expect(bus.publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'STOCK',
        ids: [CASE_ID, 'i1', 'i2'],
        actorId: ACTOR,
      },
    ]);
  });

  it('người thao tác không phải uuid thì gửi null', async () => {
    const { service, bus } = make([{ id: 'i1' }]);
    await service.publishChanged(CASE_ID, '');
    expect(bus.publish.mock.calls[0][0][0].actorId).toBeNull();
  });
});
