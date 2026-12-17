import { splitCaseUpdate } from './case-update.split';

describe('splitCaseUpdate', () => {
  it('tách field ERP khỏi field header, bỏ giá trị không gửi', () => {
    expect(
      splitCaseUpdate({
        licensePlate: '51A',
        excludeFromDebt: true,
        internalNotes: undefined,
        extraData: { a: 1 },
      }),
    ).toEqual({
      config: { excludeFromDebt: true },
      rest: { licensePlate: '51A', extraData: { a: 1 } },
    });
  });

  it('chỉ một phía thì phía kia là null', () => {
    expect(splitCaseUpdate({ classification: 'KHAC' })).toEqual({
      config: { classification: 'KHAC' },
      rest: null,
    });
    expect(splitCaseUpdate({ diagnosis: 'x' })).toEqual({
      config: null,
      rest: { diagnosis: 'x' },
    });
    expect(splitCaseUpdate({})).toEqual({ config: null, rest: null });
  });

  it('chỉ gửi cờ đã bỏ phân loại = true thì là bỏ phân loại', () => {
    expect(
      splitCaseUpdate({ classificationManuallyCleared: true }).config,
    ).toEqual({ classification: null });
  });

  it('cờ không đè phân loại được gửi; cờ false bị bỏ qua', () => {
    expect(
      splitCaseUpdate({
        categoryId: 'c1',
        classificationManuallyCleared: true,
      }).config,
    ).toEqual({ categoryId: 'c1' });
    expect(
      splitCaseUpdate({ classificationManuallyCleared: false }).config,
    ).toBeNull();
  });
});
