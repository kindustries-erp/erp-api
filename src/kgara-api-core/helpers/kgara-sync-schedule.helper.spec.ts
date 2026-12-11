import {
  getKgaraSlot,
  getNextKgaraSlot,
  isLastKgaraSlot,
  isWithinKgaraSyncWindow,
  kgaraWindowRange,
  listKgaraSlotLabels,
} from './kgara-sync-schedule.helper';

/** Dựng thời điểm theo giờ VN (UTC+7) từ chuỗi `YYYY-MM-DDTHH:MM:SS`. */
const vn = (local: string) => new Date(`${local}+07:00`);

describe('kgara-sync-schedule.helper', () => {
  describe('khung giờ 08:00–21:59 VN', () => {
    it.each([
      ['2026-12-08T07:59:59', false],
      ['2026-12-08T08:00:00', true],
      ['2026-12-08T13:45:00', true],
      ['2026-12-08T21:59:59', true],
      ['2026-12-08T22:00:00', false],
      ['2026-12-08T02:00:00', false],
    ])('%s → %s', (local, expected) => {
      expect(isWithinKgaraSyncWindow(vn(local))).toBe(expected);
    });
  });

  describe('mốc 30 phút', () => {
    it.each([
      ['2026-12-08T08:00:00', '2026-12-08_0800', '08:00'],
      ['2026-12-08T08:29:59', '2026-12-08_0800', '08:00'],
      ['2026-12-08T08:30:00', '2026-12-08_0830', '08:30'],
      ['2026-12-08T21:30:00', '2026-12-08_2130', '21:30'],
      ['2026-12-08T21:59:00', '2026-12-08_2130', '21:30'],
    ])('%s → %s', (local, key, label) => {
      const slot = getKgaraSlot(vn(local));
      expect(slot.key).toBe(key);
      expect(slot.label).toBe(label);
    });

    it('ngày của mốc theo giờ VN, không theo UTC (23:30 UTC 07/12 = 06:30 VN 08/12)', () => {
      expect(getKgaraSlot(new Date('2026-12-07T23:30:00Z')).key).toBe(
        '2026-12-08_0630',
      );
    });

    it('đủ 28 mốc/ngày, từ 08:00 đến 21:30', () => {
      const labels = listKgaraSlotLabels();
      expect(labels).toHaveLength(28);
      expect(labels[0]).toBe('08:00');
      expect(labels.at(-1)).toBe('21:30');
    });
  });

  describe('mốc cuối ngày (quét sâu)', () => {
    it.each([
      ['2026-12-08T21:30:00', true],
      ['2026-12-08T21:59:00', true],
      ['2026-12-08T21:00:00', false],
      ['2026-12-08T21:29:59', false],
      ['2026-12-08T17:00:00', false],
      ['2026-12-08T22:00:00', false],
    ])('%s → %s', (local, expected) => {
      expect(isLastKgaraSlot(vn(local))).toBe(expected);
    });
  });

  describe('mốc kế tiếp', () => {
    it.each([
      ['2026-12-08T06:00:00', '08:00', 0],
      ['2026-12-08T08:00:00', '08:00', 0],
      ['2026-12-08T08:00:01', '08:30', 0],
      ['2026-12-08T21:10:00', '21:30', 0],
      ['2026-12-08T21:31:00', '08:00', 1],
      ['2026-12-08T23:00:00', '08:00', 1],
    ])('%s → %s (+%d ngày)', (local, label, daysAhead) => {
      expect(getNextKgaraSlot(vn(local))).toEqual({ label, daysAhead });
    });
  });

  describe('cửa sổ 3 tháng gần nhất', () => {
    it('2026-12-08 → 2026-09-08..2026-12-08', () => {
      expect(kgaraWindowRange(vn('2026-12-08T10:00:00'))).toEqual({
        from: '2026-09-08',
        to: '2026-12-08',
      });
    });

    it('ngày lớn hơn số ngày của tháng đích thì lấy cuối tháng (31/05 → 28/02)', () => {
      expect(kgaraWindowRange(vn('2026-05-31T10:00:00'))).toEqual({
        from: '2026-02-28',
        to: '2026-05-31',
      });
    });

    it('tính theo ngày VN: 23:30 UTC 07/12 là ngày 08/12', () => {
      expect(kgaraWindowRange(new Date('2026-12-07T23:30:00Z')).to).toBe(
        '2026-12-08',
      );
    });
  });
});
