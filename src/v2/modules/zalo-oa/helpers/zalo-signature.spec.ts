import { createHash } from 'crypto';

import {
  computeZaloSignature,
  parseZaloSignatureHeader,
  verifyZaloSignature,
} from './zalo-signature';

describe('zalo-signature', () => {
  const appId = '2074138120372622546';
  const secret = 'oa-secret';
  const rawBody =
    '{"event_name":"user_received_message","timestamp":"1602560967477"}';
  const timestamp = '1602560967477';
  const mac = createHash('sha256')
    .update(appId + rawBody + timestamp + secret)
    .digest('hex');

  it('tính sha256(appId + rawBody + timestamp + oaSecretKey)', () => {
    expect(computeZaloSignature(appId, rawBody, timestamp, secret)).toBe(mac);
  });

  it('nhận header có hoặc không có tiền tố mac=', () => {
    expect(parseZaloSignatureHeader(`mac=${mac}`)).toBe(mac);
    expect(parseZaloSignatureHeader(`mac = ${mac.toUpperCase()}`)).toBe(mac);
    expect(parseZaloSignatureHeader(mac)).toBe(mac);
    expect(parseZaloSignatureHeader('mac=abc')).toBeNull();
    expect(parseZaloSignatureHeader(undefined)).toBeNull();
  });

  it('chữ ký đúng thì hợp lệ', () => {
    expect(
      verifyZaloSignature({
        appId,
        oaSecretKey: secret,
        rawBody,
        timestamp,
        header: `mac=${mac}`,
      }),
    ).toBe(true);
  });

  it('body bị sửa, sai secret, thiếu timestamp hoặc thiếu cấu hình thì không hợp lệ', () => {
    const base = {
      appId,
      oaSecretKey: secret,
      rawBody,
      timestamp,
      header: `mac=${mac}`,
    };
    expect(verifyZaloSignature({ ...base, rawBody: rawBody + ' ' })).toBe(
      false,
    );
    expect(verifyZaloSignature({ ...base, oaSecretKey: 'other' })).toBe(false);
    expect(verifyZaloSignature({ ...base, timestamp: undefined })).toBe(false);
    expect(verifyZaloSignature({ ...base, oaSecretKey: '' })).toBe(false);
    expect(verifyZaloSignature({ ...base, header: undefined })).toBe(false);
  });
});
