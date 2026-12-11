import {
  earliestActiveFrom,
  expiresAt,
  resolveAnchor,
  scheduleThanks,
  thanksAnchorRange,
} from './care-anchor.rules';
import { isExcludedCase, pickLatestPerPhone } from './care-candidate.rules';
import { decideFrequency } from './care-frequency.rules';
import {
  isWithinSendWindow,
  nextDaySendSlot,
  nextSendSlot,
  startOfVnDay,
  vnDateKey,
} from './care-time';

/** Giờ VN → Date (UTC+7). */
const vn = (iso: string) => new Date(`${iso}+07:00`);
const window = { sendHourFrom: 8, sendHourTo: 21, skipSunday: true };

describe('care-time', () => {
  it('startOfVnDay lấy 00:00 giờ VN', () => {
    expect(startOfVnDay(vn('2027-03-10T01:30:00'))).toEqual(
      vn('2027-03-10T00:00:00'),
    );
    expect(startOfVnDay(vn('2027-03-10T23:59:00'))).toEqual(
      vn('2027-03-10T00:00:00'),
    );
  });

  it('khung giờ gửi [8, 21) và bỏ Chủ nhật', () => {
    expect(isWithinSendWindow(vn('2027-03-10T08:00:00'), window)).toBe(true);
    expect(isWithinSendWindow(vn('2027-03-10T21:00:00'), window)).toBe(false);
    expect(isWithinSendWindow(vn('2027-03-10T07:59:00'), window)).toBe(false);
    // 2027-03-14 là Chủ nhật
    expect(isWithinSendWindow(vn('2027-03-14T10:00:00'), window)).toBe(false);
    expect(
      isWithinSendWindow(vn('2027-03-14T10:00:00'), {
        ...window,
        skipSunday: false,
      }),
    ).toBe(true);
  });

  it('nextSendSlot: trước giờ mở → 8h cùng ngày; sau giờ đóng → 8h hôm sau; Thứ bảy tối → 8h Thứ hai', () => {
    expect(nextSendSlot(vn('2027-03-10T06:00:00'), window)).toEqual(
      vn('2027-03-10T08:00:00'),
    );
    expect(nextSendSlot(vn('2027-03-10T22:00:00'), window)).toEqual(
      vn('2027-03-11T08:00:00'),
    );
    expect(nextSendSlot(vn('2027-03-13T21:30:00'), window)).toEqual(
      vn('2027-03-15T08:00:00'),
    );
    expect(nextSendSlot(vn('2027-03-10T10:15:00'), window)).toEqual(
      vn('2027-03-10T10:15:00'),
    );
  });

  it('nextDaySendSlot: 8h hôm sau', () => {
    expect(nextDaySendSlot(vn('2027-03-10T10:00:00'), window)).toEqual(
      vn('2027-03-11T08:00:00'),
    );
  });

  it('vnDateKey theo giờ VN', () => {
    expect(vnDateKey(vn('2027-03-10T23:30:00'))).toBe('2027-03-10');
  });
});

describe('care-anchor.rules (D1, plan 4.1)', () => {
  const reception = vn('2027-03-09T17:00:00');
  const delivered = vn('2027-03-08T10:00:00');
  const completed = vn('2027-03-07T10:00:00');

  it('ưu tiên phiếu tiếp nhận đã giao, rồi delivered_at của RO, rồi completed_at', () => {
    expect(
      resolveAnchor({
        receptionDeliveredAt: reception,
        caseDeliveredAt: delivered,
        caseCompletedAt: completed,
      }),
    ).toEqual({ anchorAt: reception, anchorSource: 'RECEPTION_DELIVERED' });
    expect(
      resolveAnchor({
        receptionDeliveredAt: null,
        caseDeliveredAt: delivered,
        caseCompletedAt: completed,
      }),
    ).toEqual({ anchorAt: delivered, anchorSource: 'CASE_DELIVERED' });
    expect(
      resolveAnchor({
        receptionDeliveredAt: null,
        caseDeliveredAt: null,
        caseCompletedAt: completed,
      }),
    ).toEqual({ anchorAt: completed, anchorSource: 'CASE_COMPLETED' });
    expect(
      resolveAnchor({
        receptionDeliveredAt: null,
        caseDeliveredAt: null,
        caseCompletedAt: null,
      }),
    ).toBeNull();
  });

  it('giao Thứ ba, N = 3 → gửi 8h Thứ sáu; hết hạn sau ngày N + 2', () => {
    const anchor = vn('2027-03-09T17:00:00'); // Thứ ba
    const now = vn('2027-03-10T08:00:00');
    expect(scheduleThanks(anchor, 3, window, now)).toEqual(
      vn('2027-03-12T08:00:00'),
    );
    expect(expiresAt(anchor, 3)).toEqual(vn('2027-03-15T00:00:00'));
  });

  it('ngày dự kiến rơi vào Chủ nhật thì dời sang Thứ hai', () => {
    const anchor = vn('2027-03-11T10:00:00'); // Thứ năm + 3 = Chủ nhật
    expect(scheduleThanks(anchor, 3, window, anchor)).toEqual(
      vn('2027-03-15T08:00:00'),
    );
  });

  it('job lỡ: xếp bù tin đã quá ngày dự kiến thì gửi ngay trong khung giờ', () => {
    const anchor = vn('2027-03-08T10:00:00');
    const now = vn('2027-03-12T09:30:00');
    expect(scheduleThanks(anchor, 3, window, now)).toEqual(now);
  });

  it('khoảng mốc xếp tin hôm nay: [hôm nay − N − 2, hôm nay − N], không sớm hơn active_from', () => {
    const now = vn('2027-03-12T08:00:00');
    expect(thanksAnchorRange(now, 3, null)).toEqual({
      from: vn('2027-03-07T00:00:00'),
      to: vn('2027-03-10T00:00:00'),
    });
    const activeFrom = vn('2027-03-08T15:00:00');
    expect(thanksAnchorRange(now, 3, activeFrom).from).toEqual(activeFrom);
  });

  it('active_from không được lùi quá N + 2 ngày', () => {
    expect(earliestActiveFrom(vn('2027-03-12T10:00:00'), 3)).toEqual(
      vn('2027-03-07T00:00:00'),
    );
  });
});

describe('care-candidate.rules (D7, plan 4.1)', () => {
  it.each([
    ['KY_GUI_NOI_BO', 'MAIN', false, true],
    ['OJ', 'MAIN', false, true],
    ['oj_ngoai', 'MAIN', false, true],
    ['SUA_CHUA_CHUNG', 'OJ', false, true],
    ['SUA_CHUA_CHUNG', 'MAIN', true, true],
    ['SUA_CHUA_CHUNG', 'MAIN', false, false],
    [null, 'MAIN', null, false],
  ])(
    'classification=%s, account=%s, excludeFromReports=%s → loại trừ %s',
    (classification, accountKey, excludeFromReports, expected) => {
      expect(
        isExcludedCase({ classification, accountKey, excludeFromReports }),
      ).toBe(expected);
    },
  );

  it('cùng SĐT 2 xe: gửi cho phiếu giao sau cùng', () => {
    const result = pickLatestPerPhone([
      {
        caseId: 'a',
        phone: '84912345678',
        anchorAt: vn('2027-03-09T10:00:00'),
      },
      {
        caseId: 'b',
        phone: '84912345678',
        anchorAt: vn('2027-03-09T15:00:00'),
      },
      {
        caseId: 'c',
        phone: '84987654321',
        anchorAt: vn('2027-03-09T09:00:00'),
      },
    ]);
    expect(result.get('a')).toBe('b');
    expect(result.get('b')).toBe('b');
    expect(result.get('c')).toBe('c');
  });
});

describe('care-frequency.rules (D14)', () => {
  it('đã có tin cùng chiến dịch trong dedupe_days → SKIPPED_DEDUPE', () => {
    expect(
      decideFrequency({
        sentLast30d: 0,
        maxPer30d: 2,
        sameCampaignWithinDedupe: 1,
      }),
    ).toBe('SKIPPED_DEDUPE');
  });

  it('đủ 2 tin/30 ngày → SKIPPED_FREQUENCY', () => {
    expect(
      decideFrequency({
        sentLast30d: 2,
        maxPer30d: 2,
        sameCampaignWithinDedupe: 0,
      }),
    ).toBe('SKIPPED_FREQUENCY');
    expect(
      decideFrequency({
        sentLast30d: 1,
        maxPer30d: 2,
        sameCampaignWithinDedupe: 0,
      }),
    ).toBe('OK');
  });
});
