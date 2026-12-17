import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  appendCareWebhookLog,
  careWebhookLogFile,
  toCareWebhookLogLine,
} from './care-webhook-log';

describe('care-webhook-log', () => {
  it('chỉ ghi file khi có ZALO_WEBHOOK_LOG_FILE', () => {
    expect(careWebhookLogFile(() => undefined)).toBeNull();
    expect(careWebhookLogFile(() => '  ')).toBeNull();
    expect(careWebhookLogFile(() => '/tmp/zalo.jsonl')).toBe('/tmp/zalo.jsonl');
  });

  it('mỗi dòng là một JSON và kết thúc bằng xuống dòng', () => {
    const line = toCareWebhookLogLine({
      receivedAt: '2026-12-07T00:00:00.000Z',
      eventName: 'follow',
      result: 'IGNORED',
    });
    expect(line.endsWith('\n')).toBe(true);
    expect(JSON.parse(line)).toEqual({
      receivedAt: '2026-12-07T00:00:00.000Z',
      eventName: 'follow',
      result: 'IGNORED',
    });
  });

  it('tạo thư mục và ghi nối tiếp; lỗi ghi trả false thay vì ném lỗi', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'care-webhook-'));
    const file = join(dir, 'nested', 'zalo.jsonl');
    try {
      const base = { receivedAt: 'x', eventName: 'follow', result: 'IGNORED' };
      await expect(appendCareWebhookLog(file, base)).resolves.toBe(true);
      await appendCareWebhookLog(file, { ...base, eventName: 'unfollow' });
      const lines = (await readFile(file, 'utf8')).trim().split('\n');
      expect(lines.map((l) => JSON.parse(l).eventName)).toEqual([
        'follow',
        'unfollow',
      ]);
      // Đường dẫn là thư mục: ghi lỗi nhưng không ném
      await expect(appendCareWebhookLog(dir, base)).resolves.toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
