import { Subject } from 'rxjs';

import { InvoiceSyncHookRegistry } from '../invoice-sync-hook.registry';
import {
  ORIGINAL_PDF_HOOK,
  OriginalPdfHookRegistrar,
  originalPdfHookLimit,
} from './original-pdf-hook.registrar';

describe('OriginalPdfHookRegistrar', () => {
  const batch = { runIfIdle: jest.fn() };
  const events: any[] = [];
  const progress = { emit: (e: any) => events.push(e) };
  const registry = new InvoiceSyncHookRegistry();
  const registrar = new OriginalPdfHookRegistrar(
    registry,
    batch as any,
    progress as any,
  );
  const ctx = (over: Record<string, unknown> = {}) =>
    ({
      trigger: 'range',
      direction: 'IN',
      invoiceIds: ['a', 'b'],
      progress$: new Subject(),
      runId: 'run-1',
      ...over,
    }) as any;

  beforeEach(() => {
    jest.clearAllMocks();
    events.length = 0;
    delete process.env.ORIGINAL_PDF_HOOK_LIMIT;
  });

  it('đăng ký sau các hook khác dù đăng ký trước', () => {
    registrar.onModuleInit();
    registry.register('vinfast', async () => undefined);
    registry.register('autopost', async () => undefined);
    expect(registry.names()).toEqual([
      'vinfast',
      'autopost',
      ORIGINAL_PDF_HOOK,
    ]);
  });

  it('tải PDF cho HĐ của lượt, dùng runId lượt cha, không phát done', async () => {
    batch.runIfIdle.mockResolvedValue({ total: 2, success: 2 });
    await registrar.run(ctx());
    expect(batch.runIfIdle).toHaveBeenCalledWith({
      direction: 'IN',
      ids: ['a', 'b'],
      limit: 50,
      runId: 'run-1',
      finish: false,
      trigger: 'hook',
    });
  });

  it('trigger detail chạy nền, không giữ request', async () => {
    let resolve!: (v: unknown) => void;
    batch.runIfIdle.mockReturnValue(new Promise((r) => (resolve = r)));
    await expect(
      registrar.run(ctx({ trigger: 'detail' })),
    ).resolves.toBeUndefined();
    expect(batch.runIfIdle).toHaveBeenCalledTimes(1);
    resolve({ total: 1 });
  });

  it('bỏ qua trigger bulk, lượt không có HĐ, hoặc limit 0', async () => {
    await registrar.run(ctx({ trigger: 'bulk' }));
    await registrar.run(ctx({ invoiceIds: [] }));
    process.env.ORIGINAL_PDF_HOOK_LIMIT = '0';
    await registrar.run(ctx());
    expect(batch.runIfIdle).not.toHaveBeenCalled();
  });

  it('khóa bận thì phát dòng warn trên cùng runId', async () => {
    batch.runIfIdle.mockResolvedValue(null);
    await registrar.run(ctx({ trigger: 'xml', direction: 'OUT' }));
    expect(events).toEqual([
      expect.objectContaining({
        runId: 'run-1',
        stage: 'pdf',
        level: 'warn',
        completed: false,
      }),
    ]);
  });

  it('đọc ORIGINAL_PDF_HOOK_LIMIT', () => {
    expect(originalPdfHookLimit(undefined)).toBe(50);
    expect(originalPdfHookLimit('10')).toBe(10);
    expect(originalPdfHookLimit('abc')).toBe(50);
    expect(originalPdfHookLimit('0')).toBe(0);
  });
});
