import type { SelectQueryBuilder } from 'typeorm';

import { CaseSource } from '../entities/case-garage.enums';
import { applyCaseSource } from './case-source.filter';

const fakeQb = () => {
  const andWhere = jest.fn();
  const qb = { andWhere } as unknown as SelectQueryBuilder<object>;
  return { qb, andWhere };
};

const PARAMS = { caseSourceOrigin: 'KGARA_SYNC', caseSourceAccount: 'OJ' };

describe('applyCaseSource', () => {
  it('KGARA_OJ: chỉ phiếu đồng bộ của tài khoản OJ', () => {
    const { qb, andWhere } = fakeQb();
    applyCaseSource(qb, 'c', CaseSource.KGARA_OJ);
    expect(andWhere).toHaveBeenCalledWith(
      '("c"."origin" = :caseSourceOrigin AND "c"."account_key" = :caseSourceAccount)',
      PARAMS,
    );
  });

  it('REGULAR: phủ định đúng điều kiện của KGARA_OJ (hai tập rời nhau)', () => {
    const { qb, andWhere } = fakeQb();
    applyCaseSource(qb, 'x', CaseSource.REGULAR);
    expect(andWhere).toHaveBeenCalledWith(
      'NOT ("x"."origin" = :caseSourceOrigin AND "x"."account_key" = :caseSourceAccount)',
      PARAMS,
    );
  });

  it.each([undefined, null])(
    'bỏ trống (%s): không thêm điều kiện',
    (source) => {
      const { qb, andWhere } = fakeQb();
      applyCaseSource(qb, 'c', source);
      expect(andWhere).not.toHaveBeenCalled();
    },
  );
});
