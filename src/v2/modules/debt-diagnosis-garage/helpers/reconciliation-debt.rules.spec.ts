import {
  debtSide,
  debtState,
  sumSides,
  swappedDebts,
} from './reconciliation-debt.rules';

describe('debtSide', () => {
  it('tách thiếu và dư, bỏ qua lệch 1 đồng', () => {
    expect(debtSide(100, 40)).toMatchObject({ short: 60, over: 0 });
    expect(debtSide(100, 130)).toMatchObject({ short: 0, over: 30 });
    expect(debtSide(1000, 999)).toMatchObject({ short: 0, over: 0 });
  });

  it('kết luận', () => {
    expect(debtState(debtSide(100, 100))).toBe('FULL');
    expect(debtState(debtSide(100, 0))).toBe('SHORT');
    expect(debtState(debtSide(0, 100))).toBe('OVER');
    expect(debtState(debtSide(0, 0))).toBe('NONE');
  });
});

describe('sumSides', () => {
  it('không lấy dư của bên này bù thiếu của bên kia', () => {
    expect(sumSides([debtSide(300, 0), debtSide(100, 400)])).toEqual({
      due: 400,
      paid: 400,
      short: 300,
      over: 300,
    });
  });
});

describe('swappedDebts', () => {
  it('hoa hồng thiếu đúng bằng vật tư dư', () => {
    expect(
      swappedDebts([
        debtSide(3_000_000, 0),
        debtSide(700_000, 700_000),
        debtSide(13_395_000, 16_395_000),
      ]),
    ).toEqual([0, 2]);
  });

  it('tổng thiếu bằng tổng dư khi chia nhiều khoản', () => {
    expect(
      swappedDebts([debtSide(300, 0), debtSide(200, 0), debtSide(0, 500)]),
    ).toEqual([0, 1, 2]);
  });

  it('chỉ báo đúng cặp khi còn khoản dư khác', () => {
    expect(
      swappedDebts([debtSide(300, 0), debtSide(0, 300), debtSide(0, 50)]),
    ).toEqual([0, 1]);
  });

  it('chỉ thiếu, chỉ dư, hoặc không bằng nhau thì không báo', () => {
    expect(swappedDebts([debtSide(300, 0)])).toEqual([]);
    expect(swappedDebts([debtSide(0, 300)])).toEqual([]);
    expect(swappedDebts([debtSide(300, 0), debtSide(0, 200)])).toEqual([]);
  });
});
