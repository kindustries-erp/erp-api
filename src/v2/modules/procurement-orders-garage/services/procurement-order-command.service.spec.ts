import { AbstractProcurementOrderCommandService } from '@/v2/core/data/procurement-orders/services/abstract-procurement-order-command.service';
import { GarageProcurementOrderCommandService } from './procurement-order-command.service';

describe('GarageProcurementOrderCommandService.prepareLines - chuẩn hóa mã hàng', () => {
  it('đưa dòng qua resolver danh mục (cho tạo mã) trong transaction đang chạy', async () => {
    const resolved = [{ itemCode: 'PT-000001' }];
    const resolver = { resolveLines: jest.fn().mockResolvedValue(resolved) };
    const svc = new GarageProcurementOrderCommandService(
      {} as never,
      {} as never,
      {} as never,
      resolver as never,
    );
    const manager = {} as never;
    const lines = [{ itemName: 'Lọc dầu' }] as never;

    const result = await (
      svc as unknown as {
        prepareLines(m: unknown, l: unknown): Promise<unknown>;
      }
    ).prepareLines(manager, lines);

    expect(resolver.resolveLines).toHaveBeenCalledWith(manager, lines);
    expect(result).toBe(resolved);
  });
});

describe('GarageProcurementOrderCommandService - chi nhánh mặc định', () => {
  const base = AbstractProcurementOrderCommandService.prototype;
  const actor = { id: 'u1', roles: [] };
  const m = {
    query: jest.fn().mockResolvedValue([{ id: 'pq', name: 'Phổ Quang' }]),
  };
  const svc = new GarageProcurementOrderCommandService(
    { transaction: (cb: (x: unknown) => unknown) => cb(m) } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const create = jest.spyOn(base, 'createDraft').mockResolvedValue({} as never);
  const update = jest
    .spyOn(base, 'updateHeader')
    .mockResolvedValue({} as never);

  beforeEach(() => {
    create.mockClear();
    update.mockClear();
  });
  afterAll(() => {
    create.mockRestore();
    update.mockRestore();
  });

  it('tạo đơn không chọn chi nhánh: lưu cả id và tên chi nhánh mặc định', async () => {
    await svc.createDraft(actor, { orderDate: '2026-12-20' }, []);
    expect(create).toHaveBeenCalledWith(
      actor,
      { orderDate: '2026-12-20', branchId: 'pq', branchName: 'Phổ Quang' },
      [],
      m,
    );
  });

  it('sửa đơn: bỏ chọn chi nhánh thì về mặc định, không gửi chi nhánh thì không đụng', async () => {
    await svc.updateHeader('o1', { branchId: null });
    expect(update).toHaveBeenCalledWith(
      'o1',
      { branchId: 'pq', branchName: 'Phổ Quang' },
      m,
    );
    update.mockClear();
    await svc.updateHeader('o1', { remarks: 'x' });
    expect(update).toHaveBeenCalledWith('o1', { remarks: 'x' }, undefined);
  });
});
