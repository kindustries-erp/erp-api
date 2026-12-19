import type { MessageEvent } from '@nestjs/common';
import { Observable, type Subject } from 'rxjs';

import type { EinvoiceSyncProgressEvent } from '../services/einvoice-sync-progress.service';

export const SSE_KEEP_ALIVE_MS = 15_000;

const ping = (message: string): MessageEvent => ({
  data: JSON.stringify({
    message,
    processId: 'ping',
    current: 0,
    total: 0,
    completed: false,
  }),
});

/**
 * Biến kênh tiến trình thành luồng SSE: một dòng `Connected` để mở kết nối ngay, ping 15 giây
 * giữ kết nối qua proxy, rồi mọi sự kiện của mọi lượt (web tự lọc theo `runId`).
 */
export function toSyncSseStream(
  source: Subject<EinvoiceSyncProgressEvent>,
  keepAliveMs = SSE_KEEP_ALIVE_MS,
): Observable<MessageEvent> {
  return new Observable<MessageEvent>((subscriber) => {
    subscriber.next(ping('Connected'));
    const timer = setInterval(() => subscriber.next(ping('Ping')), keepAliveMs);
    const sub = source.subscribe({
      next: (event) => subscriber.next({ data: JSON.stringify(event) }),
      error: (err) => subscriber.error(err),
      complete: () => subscriber.complete(),
    });
    return () => {
      clearInterval(timer);
      sub.unsubscribe();
    };
  });
}
