import { Subject } from 'rxjs';

import { InvoiceSyncHookRegistry } from '@/v2/modules/einvoice-sync-finance';

import {
  AUTOPOST_HOOK,
  InvoiceSyncHooksRegistrar,
  VINFAST_HOOK,
} from './invoice-sync-hooks.registrar';

function setup(withAutopost = true) {
  const registry = new InvoiceSyncHookRegistry();
  const vinfast = { syncCatalog: jest.fn(), syncLedger: jest.fn() };
  const autopost = { classifyAndAutoPost: jest.fn(async () => ({})) };
  const registrar = new InvoiceSyncHooksRegistrar(
    registry,
    vinfast as any,
    withAutopost ? (autopost as any) : undefined,
  );
  registrar.onModuleInit();
  return { registry, vinfast, autopost };
}

const progress$ = new Subject<any>();

describe('InvoiceSyncHooksRegistrar', () => {
  it('đăng ký VinFast trước, phân loại AI sau', () => {
    expect(setup().registry.names()).toEqual([VINFAST_HOOK, AUTOPOST_HOOK]);
  });

  it('lượt IN theo khoảng ngày: danh mục + sổ cái trong khoảng, phân loại từng HĐ', async () => {
    const { registry, vinfast, autopost } = setup();
    await registry.run({
      trigger: 'range',
      direction: 'IN',
      invoiceIds: ['a', 'b'],
      dateFrom: '2026-12-01',
      dateTo: '2026-12-10',
      progress$,
    });
    const range = { progress$, dateFrom: '2026-12-01', dateTo: '2026-12-10' };
    expect(vinfast.syncCatalog).toHaveBeenCalledWith(range);
    expect(vinfast.syncLedger).toHaveBeenCalledWith(range);
    expect(autopost.classifyAndAutoPost.mock.calls).toEqual([['a'], ['b']]);
  });

  it('lượt OUT: chỉ sổ cái, không danh mục, không phân loại', async () => {
    const { registry, vinfast, autopost } = setup();
    await registry.run({
      trigger: 'range',
      direction: 'OUT',
      invoiceIds: ['a'],
      dateFrom: 'x',
      dateTo: 'y',
      progress$,
    });
    expect(vinfast.syncCatalog).not.toHaveBeenCalled();
    expect(vinfast.syncLedger).toHaveBeenCalled();
    expect(autopost.classifyAndAutoPost).not.toHaveBeenCalled();
  });

  it('một hóa đơn: sổ cái theo id; tải hàng loạt: không đụng VinFast', async () => {
    const { registry, vinfast } = setup();
    await registry.run({
      trigger: 'detail',
      direction: 'IN',
      invoiceIds: ['a'],
      progress$,
    });
    expect(vinfast.syncLedger).toHaveBeenCalledWith({ invoiceIds: ['a'] });
    vinfast.syncLedger.mockClear();
    await registry.run({
      trigger: 'bulk',
      direction: 'IN',
      invoiceIds: ['a'],
      progress$,
    });
    expect(vinfast.syncLedger).not.toHaveBeenCalled();
  });

  it('phân loại lỗi một HĐ vẫn làm HĐ sau; không có service phân loại thì bỏ qua', async () => {
    const { registry, autopost } = setup();
    autopost.classifyAndAutoPost.mockRejectedValueOnce(new Error('AI down'));
    const outcomes = await registry.run({
      trigger: 'bulk',
      direction: 'IN',
      invoiceIds: ['a', 'b'],
      progress$,
    });
    expect(autopost.classifyAndAutoPost).toHaveBeenCalledTimes(2);
    expect(outcomes.every((o) => o.ok)).toBe(true);
    await expect(
      setup(false).registry.run({
        trigger: 'bulk',
        direction: 'IN',
        invoiceIds: ['a'],
        progress$,
      }),
    ).resolves.toBeDefined();
  });

  it('nhập XML chiều IN: danh mục + sổ cái theo id, phân loại chạy nền không giữ lượt', async () => {
    const { registry, vinfast, autopost } = setup();
    let release!: () => void;
    autopost.classifyAndAutoPost.mockImplementation(
      () => new Promise<any>((resolve) => (release = () => resolve({}))),
    );
    const outcomes = await registry.run({
      trigger: 'xml',
      direction: 'IN',
      invoiceIds: ['a'],
      progress$,
    });
    const byIds = { invoiceIds: ['a'], progress$ };
    expect(vinfast.syncCatalog).toHaveBeenCalledWith(byIds);
    expect(vinfast.syncLedger).toHaveBeenCalledWith(byIds);
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(autopost.classifyAndAutoPost).toHaveBeenCalledWith('a');
    release();
  });

  it('nhập XML chiều OUT: chỉ sổ cái, không danh mục, không phân loại', async () => {
    const { registry, vinfast, autopost } = setup();
    await registry.run({
      trigger: 'xml',
      direction: 'OUT',
      invoiceIds: ['a'],
      progress$,
    });
    expect(vinfast.syncCatalog).not.toHaveBeenCalled();
    expect(vinfast.syncLedger).toHaveBeenCalledWith({
      invoiceIds: ['a'],
      progress$,
    });
    expect(autopost.classifyAndAutoPost).not.toHaveBeenCalled();
  });
});
