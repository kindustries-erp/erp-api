import { Subject } from 'rxjs';

import type { EinvoiceSyncProgressEvent } from '../services/einvoice-sync-progress.service';
import { SSE_KEEP_ALIVE_MS, toSyncSseStream } from './sync-sse-stream.helper';

const event = (seq: number): EinvoiceSyncProgressEvent => ({
  processId: 'sync-progress',
  type: 'bulk',
  current: seq,
  total: 3,
  message: `dòng ${seq}`,
  completed: false,
  runId: 'r1',
  seq,
});

const parse = (m: { data: unknown }) => JSON.parse(String(m.data));

describe('toSyncSseStream', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('mở bằng dòng Connected, chuyển tiếp sự kiện, ping theo chu kỳ', () => {
    const source = new Subject<EinvoiceSyncProgressEvent>();
    const got: unknown[] = [];
    const sub = toSyncSseStream(source, 1000).subscribe((m) =>
      got.push(parse(m)),
    );
    source.next(event(1));
    jest.advanceTimersByTime(2000);
    sub.unsubscribe();

    expect(got[0]).toMatchObject({ processId: 'ping', message: 'Connected' });
    expect(got[1]).toMatchObject({ runId: 'r1', seq: 1 });
    expect(got.slice(2)).toEqual([
      expect.objectContaining({ processId: 'ping', message: 'Ping' }),
      expect.objectContaining({ processId: 'ping', message: 'Ping' }),
    ]);
  });

  it('hủy đăng ký thì dừng ping và không nhận sự kiện nữa', () => {
    const source = new Subject<EinvoiceSyncProgressEvent>();
    const got: unknown[] = [];
    toSyncSseStream(source)
      .subscribe((m) => got.push(parse(m)))
      .unsubscribe();
    source.next(event(2));
    jest.advanceTimersByTime(SSE_KEEP_ALIVE_MS * 3);

    expect(got).toHaveLength(1);
    expect(source.observed).toBe(false);
  });
});
