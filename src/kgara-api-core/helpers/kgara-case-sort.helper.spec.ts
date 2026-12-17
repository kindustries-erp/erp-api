import { SelectQueryBuilder } from 'typeorm';

import { KgaraCase } from '../entities/kgara_case.entity';
import { CASE_COST_SQL, CASE_PAYABLE_SQL } from './kgara-case-money-sql.helper';
import { applyCaseListSorts } from './kgara-case-sort.helper';

describe('applyCaseListSorts', () => {
  const run = (sorts: string | string[]) => {
    const query = {
      addSelect: jest.fn(),
      orderBy: jest.fn(),
      addOrderBy: jest.fn(),
    };
    applyCaseListSorts(
      query as unknown as SelectQueryBuilder<KgaraCase>,
      sorts,
    );
    return query;
  };

  it('cột chi phí sắp theo chi phí đã gồm HH chung', () => {
    const query = run('-chiPhi');

    expect(query.addSelect).toHaveBeenCalledWith(CASE_COST_SQL, 'sort_cost');
    expect(query.orderBy).toHaveBeenCalledWith(
      'sort_cost',
      'DESC',
      'NULLS LAST',
    );
  });

  it.each([
    'costProgress',
    'tongPhaiTra',
    'totalPayable',
    'tienConPhaiChi',
    'conPhaiTra',
    'remainingPayable',
  ])('cột %s sắp theo phải trả, không gồm HH chung', (column) => {
    const query = run(column);

    expect(query.addSelect.mock.calls).toEqual([
      [CASE_PAYABLE_SQL, 'sort_payable'],
    ]);
    expect(query.orderBy).toHaveBeenCalledWith(
      'sort_payable',
      'ASC',
      'NULLS FIRST',
    );
  });

  it('sắp cả chi phí và phải trả thì chọn hai biểu thức riêng', () => {
    const query = run(['chiPhi', '-totalPayable']);

    expect(query.addSelect).toHaveBeenCalledTimes(2);
    expect(query.addOrderBy).toHaveBeenCalledWith(
      'sort_payable',
      'DESC',
      'NULLS LAST',
    );
  });
});
