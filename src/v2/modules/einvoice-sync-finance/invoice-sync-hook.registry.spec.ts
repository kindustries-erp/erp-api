import { Subject } from 'rxjs';

import { InvoiceSyncHookRegistry } from './invoice-sync-hook.registry';

const ctx = {
  trigger: 'range' as const,
  direction: 'IN' as const,
  invoiceIds: ['a'],
  progress$: new Subject<any>(),
};

describe('InvoiceSyncHookRegistry', () => {
  it('chạy tuần tự theo thứ tự đăng ký', async () => {
    const registry = new InvoiceSyncHookRegistry();
    const order: string[] = [];
    registry.register('vinfast', async () => void order.push('vinfast'));
    registry.register('ai', async () => void order.push('ai'));
    await registry.run(ctx);
    expect(order).toEqual(['vinfast', 'ai']);
  });

  it('hook lỗi không chặn hook sau, kết quả ghi lỗi', async () => {
    const registry = new InvoiceSyncHookRegistry();
    const after = jest.fn();
    registry.register('broken', async () => {
      throw new Error('boom');
    });
    registry.register('after', after);
    const outcomes = await registry.run(ctx);
    expect(outcomes).toEqual([
      { name: 'broken', ok: false, error: 'boom' },
      { name: 'after', ok: true },
    ]);
    expect(after).toHaveBeenCalledWith(ctx);
  });

  it('đăng ký trùng tên thì thay hook cũ', async () => {
    const registry = new InvoiceSyncHookRegistry();
    const first = jest.fn();
    const second = jest.fn();
    registry.register('x', first);
    registry.register('x', second);
    await registry.run(ctx);
    expect(first).not.toHaveBeenCalled();
    expect(registry.names()).toEqual(['x']);
  });
});
