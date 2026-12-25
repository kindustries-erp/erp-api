import { InventoryMovementsGarageTransferCommandService } from './inventory-movements-garage-transfer-command.service';

const actor = { id: 'u1' } as never;
const warehouses: Record<string, { branchId: string; name: string }> = {
  main1: { branchId: 'b1', name: 'Kho chính' },
  shop1: { branchId: 'b1', name: 'Kho xưởng' },
  main2: { branchId: 'b2', name: 'Kho chính' },
};

jest.mock(
  '@/v2/modules/branches-management/helpers/garage-branch.helper',
  () => ({
    resolveGarageBranch: async (_m: unknown, id: string | null) => ({
      branchId: id ?? 'b1',
      branchName: id === 'b2' ? 'Đào Trí' : 'Phổ Quang',
    }),
  }),
);
jest.mock(
  '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper',
  () => ({
    ...jest.requireActual(
      '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper',
    ),
    transitWarehouseId: async (_m: unknown, branchId: string) =>
      `transit-${branchId}`,
    findSelectableWarehouse: async (
      _m: unknown,
      branchId: string,
      id: string,
    ) =>
      warehouses[id]?.branchId === branchId
        ? { id, name: warehouses[id].name }
        : null,
  }),
);

function setup(
  header: Record<string, unknown> = {},
  sent: unknown[] = [],
  used = false,
) {
  const lines = [
    { itemCode: 'A', itemName: 'Lọc dầu', unit: 'Cái', qty: '3', lineNo: 1 },
  ];
  const manager = {
    query: jest.fn(
      async (sql: string): Promise<any> =>
        sql.includes('advisory')
          ? []
          : sql.includes('EXISTS')
            ? [{ used }]
            : sent,
    ),
    find: jest.fn(async () => lines),
    save: jest.fn(),
  };
  const engine = {
    moveBetweenWarehouses: jest.fn(async () => [
      [
        { invoiceFlag: 0, qty: 1, unitCost: 100 },
        { invoiceFlag: 1, qty: 2, unitCost: 120 },
      ],
    ]),
    post: jest.fn(async (_m: unknown, _c: unknown, _ctx: any, input: any[]) =>
      input.map((line) => {
        const appliedUnitCost = line.unitCost ?? (line.invoiceFlag ? 130 : 100);
        return {
          ...line,
          appliedUnitCost,
          appliedAmount: appliedUnitCost * line.qty,
        };
      }),
    ),
    reverse: jest.fn(),
  };
  const service = new InventoryMovementsGarageTransferCommandService(
    {} as never,
    {} as never,
    engine as never,
    {} as never,
  ) as any;
  const doc: any = {
    id: 't1',
    status: 'DRAFT',
    voucherDate: new Date('2026-12-25'),
    branchId: 'b1',
    toBranchId: 'b1',
    fromWarehouseId: 'main1',
    toWarehouseId: 'shop1',
    ...header,
  };
  const run = (action: string) =>
    service.beforeTransition(manager, doc, action, actor);
  return { service, manager, engine, doc, lines, run };
}
const cross = { toBranchId: 'b2', toWarehouseId: 'main2' };

describe('InventoryMovementsGarageTransferCommandService', () => {
  it('cùng chi nhánh: ghi sổ chỉ đổi số lượng giữa hai kho, lưu giá vốn lên dòng', async () => {
    const { engine, doc, lines, run } = setup();
    await run('post');
    expect(engine.moveBetweenWarehouses.mock.calls[0]).toEqual(
      expect.arrayContaining([
        [
          {
            itemCode: 'A',
            qty: 3,
            fromWarehouseId: 'main1',
            toWarehouseId: 'shop1',
          },
        ],
      ]),
    );
    expect(engine.post).not.toHaveBeenCalled();
    expect(doc.totalAmount).toBe('340');
    expect(lines[0]).toMatchObject({ amount: '340', unitCost: '113.33' });
    expect(doc.routeLabel).toBe('Kho chính → Kho xưởng');
  });

  it('khác chi nhánh: gửi đưa hàng vào kho đang chuyển của bên gửi', async () => {
    const { engine, doc, run } = setup(cross);
    await run('send');
    const moves = (engine.moveBetweenWarehouses.mock.calls[0] as any[])[3];
    expect(moves[0].toWarehouseId).toBe('transit-b1');
    expect(doc.routeLabel).toBe('Phổ Quang · Kho chính → Đào Trí · Kho chính');
  });

  it('nhận: xuất khỏi bên gửi và nhập bên nhận đúng ngăn, đúng giá vốn bên gửi', async () => {
    const { engine, doc, run } = setup({ ...cross, status: 'SENT' }, [
      { itemCode: 'A', invoiceFlag: 0, qty: 1 },
      { itemCode: 'A', invoiceFlag: 1, qty: 2 },
    ]);
    await run('post');
    const [out, into] = engine.post.mock.calls as any[];
    expect(out[2].branchId).toBe('b1');
    expect(into[2].branchId).toBe('b2');
    expect(out[3]).toMatchObject([
      { direction: 'OUT', invoiceFlag: 0, warehouseId: 'transit-b1' },
      { direction: 'OUT', invoiceFlag: 1, warehouseId: 'transit-b1' },
    ]);
    expect(into[3]).toMatchObject([
      { direction: 'IN', invoiceFlag: 0, unitCost: 100, warehouseId: 'main2' },
      { direction: 'IN', invoiceFlag: 1, unitCost: 130, warehouseId: 'main2' },
    ]);
    expect(
      [...out[3], ...into[3]].every(
        (l: any) => l.transactionType === 'TRANSFER_BRANCH',
      ),
    ).toBe(true);
    expect(doc.totalAmount).toBe('360');
  });

  it('chặn sai bước: khác chi nhánh không ghi sổ thẳng, cùng chi nhánh không gửi', async () => {
    await expect(setup(cross).run('post')).rejects.toThrow('gửi hàng trước');
    await expect(setup().run('send')).rejects.toThrow('không có bước gửi');
  });

  it('chặn hai kho trùng nhau và kho không thuộc chi nhánh', async () => {
    await expect(setup({ toWarehouseId: 'main1' }).run('post')).rejects.toThrow(
      'phải khác nhau',
    );
    await expect(setup({ toWarehouseId: 'main2' }).run('post')).rejects.toThrow(
      'Kho nhận không thuộc',
    );
  });

  it('hủy đảo mọi giao dịch của phiếu; phiếu khác chi nhánh xếp hàng qua khóa chung', async () => {
    const { engine, manager, run } = setup({ ...cross, status: 'SENT' });
    await run('cancel');
    expect(engine.reverse).toHaveBeenCalledTimes(1);
    expect(String(manager.query.mock.calls[0][0])).toContain('advisory');
  });

  it('hủy phiếu đã nhận: đảo theo ngày nhận, hàng đã dùng thì chặn', async () => {
    const receivedAt = new Date('2026-12-30');
    const done = { ...cross, status: 'POSTED', receivedAt };
    const ok = setup(done);
    await ok.run('cancel');
    expect((ok.engine.reverse.mock.calls[0] as any[])[2].transactionDate).toBe(
      receivedAt,
    );
    const blocked = setup(done, [], true);
    await expect(blocked.run('cancel')).rejects.toThrow('không hủy được phiếu');
    expect(blocked.engine.reverse).not.toHaveBeenCalled();
  });

  it('kho nhận đã đóng thì không nhận được hàng', async () => {
    const { engine, run } = setup({
      ...cross,
      toWarehouseId: 'closed',
      status: 'SENT',
    });
    await expect(run('post')).rejects.toThrow('Kho nhận đã ngừng dùng');
    expect(engine.post).not.toHaveBeenCalled();
  });

  it('ghi người gửi khi gửi, người nhận khi nhận; ghi sổ trong chi nhánh không có người nhận', () => {
    const { service } = setup();
    const doc: any = { status: 'DRAFT' };
    service.applyFields(doc, 'post', actor);
    expect(doc.receivedBy).toBeUndefined();
    service.applyFields(doc, 'send', actor);
    expect(doc.sentBy).toBe('u1');
    doc.status = 'SENT';
    service.applyFields(doc, 'post', actor);
    expect(doc.receivedBy).toBe('u1');
  });
});
