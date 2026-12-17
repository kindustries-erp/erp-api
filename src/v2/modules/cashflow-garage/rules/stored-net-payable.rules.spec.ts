import { resolveStoredNetPayable } from './stored-net-payable.rules';

describe('resolveStoredNetPayable', () => {
  it('recomputes from raw when discount fields exist', () => {
    const item = {
      tienCoThue: 1,
      rawData: {
        TienCoThue: 5855800,
        TienChietKhau: 546250,
        TongTienThanhToan: 5309550,
      },
    };
    expect(resolveStoredNetPayable(item)).toBe(5309550);
  });

  it('keeps the stored net when raw lacks discount fields (list row)', () => {
    const item = {
      tienCoThue: 5309550,
      rawData: { TienCoThue: 5855800, TienThanhToanKH: 0 },
    };
    expect(resolveStoredNetPayable(item)).toBe(5309550);
  });

  it('falls back to extractNetPayableAmount when nothing is stored', () => {
    const item = { tienCoThue: 0, rawData: { TienCoThue: 1000 } };
    expect(resolveStoredNetPayable(item)).toBe(1000);
  });

  it('returns 0 for missing input', () => {
    expect(resolveStoredNetPayable(null)).toBe(0);
  });
});
