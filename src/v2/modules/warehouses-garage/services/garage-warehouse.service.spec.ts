import { GarageWarehouseService } from './garage-warehouse.service';

const warehouse = (over = {}) => ({
  id: 'w1',
  branchId: 'b1',
  code: 'KX',
  name: 'Kho xưởng',
  purpose: 'WORKSHOP',
  isDefault: false,
  isActive: true,
  note: null,
  extraData: {},
  isDeleted: false,
  ...over,
});

function build(
  entity: Record<string, any>,
  usage = { items: 0, incoming: 0 },
  duplicates = 0,
) {
  const manager: any = {
    findOne: jest.fn(async () => entity),
    count: jest.fn(async () => duplicates),
    update: jest.fn(),
    create: jest.fn((_e: unknown, row: object) => ({ id: 'new', ...row })),
    save: jest.fn(async (row: unknown) => row),
    query: jest.fn(async (sql: string) =>
      sql.includes('AS "incoming"') ? [usage] : [{ id: 'b1', name: 'PQ' }],
    ),
  };
  const dataSource = {
    manager,
    query: jest.fn(async () => []),
    transaction: (work: (m: unknown) => unknown) => work(manager),
  };
  return { service: new GarageWarehouseService(dataSource as never), manager };
}

describe('GarageWarehouseService', () => {
  it('tạo kho: mã viết hoa, trùng mã trong chi nhánh thì 409', async () => {
    const dto = {
      branchId: 'b1',
      code: ' kx ',
      name: 'Kho xưởng',
      purpose: 'WORKSHOP' as const,
    };
    const ok = build(warehouse());
    await ok.service.create(dto, 'u1');
    expect(ok.manager.save.mock.calls[0][0]).toMatchObject({
      code: 'KX',
      createdBy: 'u1',
    });
    const dup = build(warehouse(), undefined, 1);
    await expect(dup.service.create(dto, 'u1')).rejects.toThrow(
      'Mã kho KX đã có',
    );
  });

  it('đặt kho chính khác làm mặc định thì bỏ mặc định cũ trước', async () => {
    const { service, manager } = build(warehouse({ purpose: 'MAIN' }));
    await service.update('w1', { isDefault: true });
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { branchId: 'b1', isDefault: true },
      { isDefault: false },
    );
    expect(manager.save.mock.calls[0][0].isDefault).toBe(true);
  });

  it('chỉ kho chính đang dùng mới làm mặc định được', async () => {
    const { service } = build(warehouse());
    await expect(service.update('w1', { isDefault: true })).rejects.toThrow(
      'Chỉ kho chính đang dùng',
    );
  });

  it.each([{ isActive: false }, { purpose: 'DEFECT' }, { isDefault: false }])(
    'không gỡ được vai trò của kho chính mặc định: %o',
    async (dto) => {
      const { service } = build(
        warehouse({ purpose: 'MAIN', isDefault: true }),
      );
      await expect(service.update('w1', dto as never)).rejects.toThrow(
        'kho chính mặc định',
      );
    },
  );

  it('kho còn hàng hoặc còn phiếu chuyển tới thì không ngừng dùng, không xóa được', async () => {
    const stocked = build(warehouse(), { items: 3, incoming: 0 });
    await expect(
      stocked.service.update('w1', { isActive: false }),
    ).rejects.toThrow('còn 3 mã hàng');
    const incoming = build(warehouse(), { items: 0, incoming: 1 });
    await expect(incoming.service.remove('w1')).rejects.toThrow(
      '1 phiếu điều chuyển chưa nhận',
    );
    expect(incoming.manager.save).not.toHaveBeenCalled();
  });

  it('kho đang chuyển không xóa, không đổi mục đích', async () => {
    const { service } = build(warehouse({ purpose: 'TRANSIT' }));
    await expect(service.remove('w1')).rejects.toThrow('Không xóa được');
    await expect(service.update('w1', { purpose: 'MAIN' })).rejects.toThrow(
      'do hệ thống quản',
    );
  });
});
