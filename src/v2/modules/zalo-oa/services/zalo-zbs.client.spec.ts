import type { ConfigService } from '@nestjs/config';

import type { ZaloHttpClient, ZaloHttpResult } from './zalo-http.client';
import { ZaloTokenService } from './zalo-token.service';
import { toSendResult, ZaloZbsClient } from './zalo-zbs.client';

const BASE_ENV: Record<string, string> = {
  ZALO_APP_ID: 'app',
  ZALO_APP_SECRET: 'app-secret',
  ZALO_ACCESS_TOKEN: 'access-1',
  ZALO_REFRESH_TOKEN: 'refresh-1',
  ZALO_DEV_ALLOWED_PHONES: '0912345678, 0987654321',
};

const input = {
  phone: '84912345678',
  templateId: '678505',
  templateData: { customer_name: 'An' },
  trackingId: 'abc123',
};

const sent: ZaloHttpResult = {
  kind: 'response',
  status: 200,
  body: {
    error: 0,
    message: 'Success',
    data: {
      msg_id: 'm1',
      sent_time: '1626926349402',
      quota: { remainingQuota: '499' },
    },
  },
};

function make(env: Record<string, string>, responses: ZaloHttpResult[]) {
  const request = jest.fn((_url: string, _init: RequestInit) =>
    Promise.resolve(
      responses.shift() ?? { kind: 'response' as const, status: 200, body: {} },
    ),
  );
  const http = { request } as unknown as ZaloHttpClient;
  const tokens = new ZaloTokenService(
    { get: (key: string) => env[key] } as ConfigService,
    http,
  );
  return { client: new ZaloZbsClient(http, tokens), request, tokens };
}

const bodyOf = (request: jest.Mock, call = 0) =>
  JSON.parse((request.mock.calls[call][1] as RequestInit).body as string) as {
    mode?: string;
    phone: string;
  };

describe('ZaloZbsClient', () => {
  it('development: gửi kèm mode=development tới SĐT trong danh sách cho phép', async () => {
    const { client, request } = make(BASE_ENV, [sent]);
    const result = await client.sendTemplate(input);
    expect(result).toMatchObject({
      outcome: 'SENT',
      msgId: 'm1',
      remainingQuota: 499,
    });
    expect(bodyOf(request).mode).toBe('development');
  });

  it('development: SĐT ngoài danh sách thì không gọi Zalo', async () => {
    const { client, request } = make(BASE_ENV, []);
    const result = await client.sendTemplate({
      ...input,
      phone: '84911111111',
    });
    expect(result).toMatchObject({
      outcome: 'NOT_SENT',
      reason: 'DEV_PHONE_NOT_ALLOWED',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('production: không gửi mode, gửi được mọi SĐT', async () => {
    const { client, request } = make(
      { ...BASE_ENV, ZALO_SEND_MODE: 'production' },
      [sent],
    );
    await client.sendTemplate({ ...input, phone: '84911111111' });
    expect(bodyOf(request).mode).toBeUndefined();
  });

  it('lỗi token -124: refresh một lần rồi gửi lại', async () => {
    const { client, request } = make(BASE_ENV, [
      { kind: 'response', status: 200, body: { error: -124, message: 'x' } },
      {
        kind: 'response',
        status: 200,
        body: { access_token: 'a2', refresh_token: 'r2', expires_in: 90000 },
      },
      sent,
    ]);
    const result = await client.sendTemplate(input);
    expect(result.outcome).toBe('SENT');
    expect(request).toHaveBeenCalledTimes(3);
    expect(
      (request.mock.calls[2][1] as { headers: Record<string, string> }).headers
        .access_token,
    ).toBe('a2');
  });

  it('token đã hỏng thì không gọi Zalo', async () => {
    const { client, request, tokens } = make(BASE_ENV, []);
    tokens.markInvalid('TEST');
    const result = await client.sendTemplate(input);
    expect(result).toMatchObject({
      outcome: 'NOT_SENT',
      reason: 'TOKEN_UNAVAILABLE',
    });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('toSendResult', () => {
  it('lỗi Zalo trả ZALO_ERROR kèm mã', () => {
    expect(
      toSendResult({
        kind: 'response',
        status: 200,
        body: { error: -108, message: 'Phone number invalid' },
      }),
    ).toEqual({
      outcome: 'ZALO_ERROR',
      code: -108,
      message: 'Phone number invalid',
    });
  });

  it('timeout là UNCERTAIN, lỗi DNS là NOT_SENT', () => {
    expect(
      toSendResult({ kind: 'network', uncertain: true, message: 'TIMEOUT' })
        .outcome,
    ).toBe('UNCERTAIN');
    expect(
      toSendResult({ kind: 'network', uncertain: false, message: 'ENOTFOUND' }),
    ).toMatchObject({ outcome: 'NOT_SENT', reason: 'NETWORK' });
  });

  it('5xx không đọc được body là UNCERTAIN', () => {
    expect(toSendResult({ kind: 'response', status: 502, body: null })).toEqual(
      { outcome: 'UNCERTAIN', message: 'HTTP_502' },
    );
  });
});
