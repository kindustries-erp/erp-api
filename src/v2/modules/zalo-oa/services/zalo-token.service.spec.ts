import type { ConfigService } from '@nestjs/config';

import type { ZaloHttpClient, ZaloHttpResult } from './zalo-http.client';
import { ZALO_OAUTH_URL, ZaloTokenService } from './zalo-token.service';

const ENV: Record<string, string> = {
  ZALO_APP_ID: 'app',
  ZALO_APP_SECRET: 'app-secret',
  ZALO_ACCESS_TOKEN: 'access-1',
  ZALO_REFRESH_TOKEN: 'refresh-1',
};

function make(
  env: Record<string, string> = ENV,
  responses: ZaloHttpResult[] = [],
) {
  const request = jest.fn((_url: string, _init: RequestInit) =>
    Promise.resolve(
      responses.shift() ?? { kind: 'response' as const, status: 200, body: {} },
    ),
  );
  const config = { get: (key: string) => env[key] } as ConfigService;
  const service = new ZaloTokenService(config, {
    request,
  } as unknown as ZaloHttpClient);
  return { service, request };
}

describe('ZaloTokenService', () => {
  it('đọc token từ env, trạng thái OK, thông tin kết nối không chứa token', async () => {
    const { service } = make();
    expect(service.status).toBe('OK');
    await expect(service.getAccessToken()).resolves.toBe('access-1');
    expect(JSON.stringify(service.getConnectionInfo())).not.toMatch(
      /access-1|refresh-1/,
    );
  });

  it('thiếu cấu hình thì NOT_CONFIGURED và không cấp token', async () => {
    const { service } = make({});
    expect(service.status).toBe('NOT_CONFIGURED');
    await expect(service.getAccessToken()).rejects.toThrow();
  });

  it('refresh thành công: thay cặp token trong RAM, gửi secret_key và grant_type=refresh_token', async () => {
    const { service, request } = make(ENV, [
      {
        kind: 'response',
        status: 200,
        body: {
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          expires_in: '90000',
        },
      },
    ]);
    await expect(service.refresh()).resolves.toBe(true);
    await expect(service.getAccessToken()).resolves.toBe('access-2');
    const [url, init] = request.mock.calls[0];
    expect(url).toBe(ZALO_OAUTH_URL);
    expect((init.headers as Record<string, string>).secret_key).toBe(
      'app-secret',
    );
    expect(init.body as string).toContain('grant_type=refresh_token');
    expect(init.body as string).toContain('refresh_token=refresh-1');
  });

  it('hai lời gọi refresh đồng thời chỉ gọi Zalo một lần', async () => {
    const { service, request } = make(ENV, [
      {
        kind: 'response',
        status: 200,
        body: { access_token: 'a', refresh_token: 'r', expires_in: 90000 },
      },
    ]);
    await Promise.all([service.refresh(), service.refresh()]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('Zalo từ chối refresh thì TOKEN_INVALID, không cấp token nữa', async () => {
    const { service } = make(ENV, [
      {
        kind: 'response',
        status: 200,
        body: { error: -14014, error_name: 'Invalid refresh token' },
      },
    ]);
    await expect(service.refresh()).resolves.toBe(false);
    expect(service.status).toBe('TOKEN_INVALID');
    await expect(service.getAccessToken()).rejects.toThrow();
    expect(service.getConnectionInfo().lastError).toContain('-14014');
  });

  it('refresh lỗi mạng thì giữ trạng thái OK để lần sau thử lại', async () => {
    const { service } = make(ENV, [
      { kind: 'network', uncertain: false, message: 'ENOTFOUND' },
    ]);
    await expect(service.refresh()).resolves.toBe(false);
    expect(service.status).toBe('OK');
  });

  it('shouldRefresh khi còn dưới 1 giờ', () => {
    const { service } = make();
    const expiresAt = service.getConnectionInfo().expiresAt as Date;
    expect(service.shouldRefresh(new Date())).toBe(false);
    expect(
      service.shouldRefresh(new Date(expiresAt.getTime() - 30 * 60 * 1000)),
    ).toBe(true);
  });
});
