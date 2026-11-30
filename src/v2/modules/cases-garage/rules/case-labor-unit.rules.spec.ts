import { isLaborUnit } from './case-labor-unit.rules';

describe('isLaborUnit', () => {
  it.each([
    'Công',
    'công',
    'CÔNG',
    'cõng',
    'Cọng',
    'Công - 1',
    'Công sơn',
    ' giờ công ',
  ])('%p là công', (unit) => expect(isLaborUnit(unit)).toBe(true));

  it.each(['Lần', 'Xe', 'Cái', 'Lượt', 'C', 'Cá', 'Conlon', '', null])(
    '%p không phải công',
    (unit) => expect(isLaborUnit(unit)).toBe(false),
  );
});
