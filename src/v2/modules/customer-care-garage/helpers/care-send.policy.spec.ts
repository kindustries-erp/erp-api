import { decideSendOutcome } from './care-send.policy';

const vn = (iso: string) => new Date(`${iso}+07:00`);
const ctx = (attempts = 1) => ({
  attempts,
  now: vn('2027-03-10T10:00:00'),
  window: { sendHourFrom: 8, sendHourTo: 21, skipSunday: true },
});

describe('decideSendOutcome (plan 4.6, 4.8)', () => {
  it('gửi thành công → SENT', () => {
    expect(
      decideSendOutcome(
        {
          outcome: 'SENT',
          msgId: 'm',
          sentAt: new Date(),
          remainingQuota: 10,
        },
        ctx(),
      ).status,
    ).toBe('SENT');
  });

  it('timeout → UNKNOWN, không hẹn gửi lại', () => {
    const out = decideSendOutcome(
      { outcome: 'UNCERTAIN', message: 'TIMEOUT' },
      ctx(),
    );
    expect(out.status).toBe('UNKNOWN');
    expect(out.scheduledAt).toBeUndefined();
  });

  it('lỗi kết nối chắc chắn chưa gửi: thử lại sau 30 phút, tối đa 3 lần', () => {
    const notSent = {
      outcome: 'NOT_SENT' as const,
      reason: 'NETWORK' as const,
      message: 'ENOTFOUND',
    };
    expect(decideSendOutcome(notSent, ctx(1))).toMatchObject({
      status: 'PENDING',
      scheduledAt: vn('2027-03-10T10:30:00'),
    });
    expect(decideSendOutcome(notSent, ctx(3)).status).toBe('FAILED');
  });

  it('SĐT ngoài danh sách dev → SKIPPED_DEV', () => {
    expect(
      decideSendOutcome(
        {
          outcome: 'NOT_SENT',
          reason: 'DEV_PHONE_NOT_ALLOWED',
          message: 'x',
        },
        ctx(),
      ).status,
    ).toBe('SKIPPED_DEV');
  });

  it('token không dùng được → giữ PENDING, dừng lô, báo admin', () => {
    expect(
      decideSendOutcome(
        { outcome: 'NOT_SENT', reason: 'TOKEN_UNAVAILABLE', message: 'x' },
        ctx(),
      ),
    ).toMatchObject({ status: 'PENDING', stopBatch: true, alert: 'TOKEN' });
  });

  it('-115 hết số dư → giữ PENDING, dừng lô, báo admin', () => {
    expect(
      decideSendOutcome(
        { outcome: 'ZALO_ERROR', code: -115, message: 'Out of quota' },
        ctx(),
      ),
    ).toMatchObject({ status: 'PENDING', stopBatch: true, alert: 'BALANCE' });
  });

  it('-1351 OA bị chặn → dừng toàn bộ', () => {
    expect(
      decideSendOutcome(
        { outcome: 'ZALO_ERROR', code: -1351, message: 'x' },
        ctx(),
      ),
    ).toMatchObject({ stopAll: true, alert: 'OA_BLOCKED' });
  });

  it('-144 hết quota ngày → hẹn 8h hôm sau', () => {
    expect(
      decideSendOutcome(
        { outcome: 'ZALO_ERROR', code: -144, message: 'x' },
        ctx(),
      ),
    ).toMatchObject({
      status: 'PENDING',
      scheduledAt: vn('2027-03-11T08:00:00'),
    });
  });

  it('-108 SĐT sai → FAILED; -141 từ chối nhận → FAILED và bật cờ', () => {
    expect(
      decideSendOutcome(
        { outcome: 'ZALO_ERROR', code: -108, message: 'x' },
        ctx(),
      ),
    ).toMatchObject({ status: 'FAILED', errorCode: -108 });
    expect(
      decideSendOutcome(
        { outcome: 'ZALO_ERROR', code: -141, message: 'x' },
        ctx(),
      ),
    ).toMatchObject({ status: 'FAILED', optOut: true });
  });
});
