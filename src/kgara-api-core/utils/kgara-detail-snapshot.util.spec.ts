import {
  buildDetailSnapshot,
  headerOutOfSync,
  isDetailStale,
} from './kgara-detail-snapshot.util';

describe('kgara-detail-snapshot.util', () => {
  const base = {
    tinhTrangDichVu: 3,
    tienCoThue: '1000000.00',
    ngayHoanThanhCongViec: new Date('2026-09-03T00:00:00.000Z'),
  };
  /** Đầu phiếu khớp chi tiết: TongTienThanhToan = TienCoThue − TienChietKhau. */
  const syncedRaw = {
    TienCoThue: 1000000,
    TienChietKhau: 0,
    TongTienThanhToan: 1000000,
  };

  describe('chưa có snapshot', () => {
    it('không cũ khi đầu phiếu khớp chi tiết', () => {
      expect(isDetailStale({ ...base, rawData: { ...syncedRaw } })).toBe(false);
    });

    it('không cũ khi chưa có chi tiết (không có TongTienThanhToan)', () => {
      expect(isDetailStale({ ...base, rawData: {} })).toBe(false);
      expect(isDetailStale({ ...base, rawData: { TienCoThue: 2000000 } })).toBe(
        false,
      );
    });

    it('cũ khi sync danh sách đã đổi TienCoThue (mẫu GR-PDV2610-0042)', () => {
      const rawData = {
        TienCoThue: 31330800,
        TienChietKhau: 0,
        TongTienThanhToan: 14910000,
      };
      expect(isDetailStale({ ...base, tienCoThue: 14910000, rawData })).toBe(
        true,
      );
    });
  });

  describe('snapshot mới (có headerTienCoThue)', () => {
    const snapAt = (raw: Record<string, unknown>) =>
      buildDetailSnapshot({ ...base, rawData: raw });

    it('buildDetailSnapshot ghi TienCoThue của raw', () => {
      expect(snapAt({ TienCoThue: '864000' }).headerTienCoThue).toBe(864000);
      expect(snapAt({}).headerTienCoThue).toBe(0);
    });

    it('không cũ khi list-level và TienCoThue của raw không đổi', () => {
      const rawData = { ...syncedRaw, __detailSnapshot: snapAt(syncedRaw) };
      expect(isDetailStale({ ...base, rawData })).toBe(false);
    });

    it('cũ khi sync danh sách đổi TienCoThue dù cột tien_co_thue giữ nguyên (mẫu GN-PDV2612-0011)', () => {
      const atDetail = { TienCoThue: 900000, TongTienThanhToan: 900000 };
      const rawData = {
        ...atDetail,
        TienCoThue: 2808000,
        __detailSnapshot: buildDetailSnapshot({
          ...base,
          tienCoThue: 900000,
          rawData: atDetail,
        }),
      };
      expect(isDetailStale({ ...base, tienCoThue: 900000, rawData })).toBe(
        true,
      );
    });

    it('phiếu KGara lệch sẵn sau khi tải lại thì không bị tải lại mãi (chống lặp)', () => {
      // GN-PDV2611-0019: chi tiết KGara có TienCoThue 540.000 nhưng TongTienThanhToan 0
      const raw = { TienCoThue: 540000, TongTienThanhToan: 0 };
      expect(headerOutOfSync(raw)).toBe(true);
      const rawData = { ...raw, __detailSnapshot: snapAt(raw) };
      expect(isDetailStale({ ...base, rawData })).toBe(false);
    });

    it('chênh trong sai số 1 đồng thì không cũ', () => {
      const rawData = {
        ...syncedRaw,
        TienCoThue: 1000000.5,
        __detailSnapshot: snapAt(syncedRaw),
      };
      expect(isDetailStale({ ...base, rawData })).toBe(false);
    });
  });

  describe('snapshot cũ (thiếu headerTienCoThue)', () => {
    const legacySnap = {
      tinhTrang: 3,
      tienCoThue: 1000000,
      ngayHoanThanh: '2026-09-03T00:00:00.000Z',
    };

    it('không cũ khi đầu phiếu khớp chi tiết', () => {
      const rawData = { ...syncedRaw, __detailSnapshot: legacySnap };
      expect(isDetailStale({ ...base, rawData })).toBe(false);
    });

    it('cũ khi đầu phiếu lệch chi tiết (mẫu GN-PDV2612-0008)', () => {
      const rawData = {
        TienCoThue: 864000,
        TienChietKhau: 0,
        TongTienThanhToan: 0,
        __detailSnapshot: { ...legacySnap, tienCoThue: 0 },
      };
      expect(isDetailStale({ ...base, tienCoThue: 0, rawData })).toBe(true);
    });
  });

  it('cũ khi đổi trạng thái, số tiền hoặc ngày hoàn thành (AC-9)', () => {
    const rawData = {
      ...syncedRaw,
      __detailSnapshot: buildDetailSnapshot({ ...base, rawData: syncedRaw }),
    };
    expect(isDetailStale({ ...base, tinhTrangDichVu: 4, rawData })).toBe(true);
    expect(isDetailStale({ ...base, tienCoThue: 2000000, rawData })).toBe(true);
    expect(
      isDetailStale({
        ...base,
        ngayHoanThanhCongViec: new Date('2026-09-05T00:00:00.000Z'),
        rawData,
      }),
    ).toBe(true);
  });
});
