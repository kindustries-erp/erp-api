import { Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import type { DocumentChangedEvent } from '../contracts/flow-events.contract';
import { FlowEventsModule } from '../flow-events.module';
import { FlowEventBus } from './flow-event-bus';

const changed = (
  ids: string[],
  over: Partial<DocumentChangedEvent> = {},
): DocumentChangedEvent => ({
  type: 'DOCUMENT_CHANGED',
  scope: 'CASHFLOW',
  ids,
  actorId: 'u1',
  ...over,
});

describe('FlowEventBus', () => {
  it('gộp sự kiện cùng nhóm và người làm, bỏ id trùng', async () => {
    const bus = new FlowEventBus();
    const handler = jest.fn(() => Promise.resolve());
    bus.subscribe('DOCUMENT_CHANGED', 'posting', handler);
    await bus.publish([
      changed(['a', 'b']),
      changed(['i'], { scope: 'INVOICE' }),
      changed(['b', 'c']),
      changed(['a'], { actorId: null }),
    ]);
    expect(handler.mock.calls).toEqual([
      [changed(['a', 'b', 'c'])],
      [changed(['i'], { scope: 'INVOICE' })],
      [changed(['a'], { actorId: null })],
    ]);
  });

  it('không có id hoặc không có người nghe thì không làm gì', async () => {
    const bus = new FlowEventBus();
    await expect(bus.publish([changed(['a'])])).resolves.toBeUndefined();
    const handler = jest.fn(() => Promise.resolve());
    bus.subscribe('DOCUMENT_CHANGED', 'posting', handler);
    await bus.publish([changed([]), changed([], { scope: 'INVOICE' })]);
    await bus.publish([]);
    expect(handler).not.toHaveBeenCalled();
  });

  it('người nghe lỗi (kể cả ném đồng bộ) chỉ ghi log, người khác vẫn chạy', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const bus = new FlowEventBus();
    const ok = jest.fn(() => Promise.resolve());
    bus.subscribe('DOCUMENT_CHANGED', 'reject', () =>
      Promise.reject(new Error('hỏng')),
    );
    bus.subscribe('DOCUMENT_CHANGED', 'throw', () => {
      throw new Error('đồng bộ');
    });
    bus.subscribe('DOCUMENT_CHANGED', 'ok', ok);
    await expect(bus.publish([changed(['a'])])).resolves.toBeUndefined();
    expect(ok).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/reject.*hỏng/));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/throw.*đồng bộ/));
    warn.mockRestore();
  });

  it('chờ người nghe xong mới trả về', async () => {
    const bus = new FlowEventBus();
    let done = false;
    bus.subscribe('DOCUMENT_CHANGED', 'slow', async () => {
      await new Promise((resolve) => setImmediate(resolve));
      done = true;
    });
    await bus.publish([changed(['a'])]);
    expect(done).toBe(true);
  });

  it('chặn đăng ký trùng tên', () => {
    const bus = new FlowEventBus();
    const handler = () => Promise.resolve();
    bus.subscribe('DOCUMENT_CHANGED', 'posting', handler);
    expect(() => bus.subscribe('DOCUMENT_CHANGED', 'posting', handler)).toThrow(
      'posting',
    );
  });

  it('FlowEventsModule global: bên phát và bên nghe dùng chung một bus', async () => {
    const received: string[][] = [];

    @Injectable()
    class Listener implements OnModuleInit {
      constructor(private readonly bus: FlowEventBus) {}
      onModuleInit() {
        this.bus.subscribe('DOCUMENT_CHANGED', 'listener', (event) => {
          received.push(event.ids);
          return Promise.resolve();
        });
      }
    }
    @Injectable()
    class Publisher {
      constructor(readonly bus: FlowEventBus) {}
    }
    @Module({ providers: [Listener] })
    class ListenerModule {}
    @Module({ providers: [Publisher] })
    class PublisherModule {}

    const app = await Test.createTestingModule({
      imports: [FlowEventsModule, ListenerModule, PublisherModule],
    }).compile();
    await app.init();
    await app.get(Publisher, { strict: false }).bus.publish([changed(['a'])]);
    expect(received).toEqual([['a']]);
    await app.close();
  });
});
