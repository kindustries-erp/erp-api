import { Repository } from 'typeorm';

import { applyListSummaries } from '@/common/utils/table-query';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import { OpexCostGroup } from '../entities/operating-expense-garage.enums';
import { OperatingExpenseGarageQueryService } from './operating-expense-garage-query.service';

jest.mock('@/common/utils/table-query', () => ({
  ...jest.requireActual('@/common/utils/table-query'),
  applyListSummaries: jest.fn(),
}));

const B1 = '11111111-1111-4111-8111-111111111111';

function build() {
  const qb: Record<string, jest.Mock> = {};
  for (const name of [
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'select',
    'skip',
    'take',
  ]) {
    qb[name] = jest.fn().mockReturnValue(qb);
  }
  qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
  qb.getOne = jest.fn().mockResolvedValue(null);
  const repo = {
    createQueryBuilder: jest.fn(() => qb),
    manager: { query: jest.fn() },
  };
  const service = new OperatingExpenseGarageQueryService(
    repo as unknown as Repository<OperatingExpenseGarage>,
  );
  const sqls = () => qb.andWhere.mock.calls.map((c: unknown[]) => String(c[0]));
  return { service, qb, sqls };
}

describe('OperatingExpenseGarageQueryService', () => {
  const summaries = applyListSummaries as jest.Mock;
  beforeEach(() => {
    summaries.mockReset().mockResolvedValue({ amount: null, ojAmount: null });
  });

  it('chỉ đọc dòng chưa xóa mềm; lọc khoảng kỳ, nhóm, nguồn; phân trang', async () => {
    const { service, qb } = build();
    await service.findAll({
      page: 2,
      pageSize: 10,
      periodFrom: '2026-01',
      periodTo: '2026-06',
      costGroup: OpexCostGroup.COGS,
      source: 'NATIVE',
    } as never);
    expect(qb.where).toHaveBeenCalledWith('o.isDeleted = :isDeleted', {
      isDeleted: false,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('o.periodStart >= :periodFrom', {
      periodFrom: '2026-01-01',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('o.periodStart <= :periodTo', {
      periodTo: '2026-06-01',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('o.costGroup = :costGroup', {
      costGroup: 'COGS',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('o.source = :source', {
      source: 'NATIVE',
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
  });

  it('header chi nhánh ưu tiên hơn query.branchId', async () => {
    const { service, qb } = build();
    await service.findAll({ branchId: 'q-branch' } as never, B1);
    expect(qb.andWhere).toHaveBeenCalledWith(
      ':scopeBranchId = ANY(o.branchIds)',
      { scopeBranchId: B1 },
    );
  });

  it('lọc cột chi nhánh theo mảng: overlap, __BLANK__, bỏ giá trị không phải UUID', async () => {
    const { service, qb, sqls } = build();
    await service.findAll({
      column_filters: JSON.stringify({
        branchIds: [B1, 'x'],
        branch_id: ['__BLANK__'],
      }),
    } as never);
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(o.branchIds && ARRAY[:...filterBranchIds]::uuid[] OR cardinality(o.branchIds) = 0)',
      { filterBranchIds: [B1] },
    );
    expect(sqls().some((q) => q.includes('branch_id'))).toBe(false);
  });

  it('summaries mặc định amount + ojAmount; theo summary_keys khi có', async () => {
    const { service } = build();
    await service.findAll({} as never);
    expect(summaries.mock.calls[0][1].keys).toEqual(['amount', 'ojAmount']);
    await service.findAll({ summary_keys: 'amount' } as never);
    expect(summaries.mock.calls[1][1].keys).toEqual(['amount']);
  });

  it('pageSize tối đa 200; sắp mặc định kỳ giảm dần', async () => {
    const { service, qb } = build();
    await service.findAll({ pageSize: 9999 } as never);
    expect(qb.take).toHaveBeenCalledWith(200);
    expect(qb.orderBy).toHaveBeenCalledWith('o.periodStart', 'DESC');
  });

  it('column-options: cột ngoài whitelist trả trang rỗng, không truy vấn', async () => {
    const { service, qb } = build();
    const res = await service.findColumnOptions(
      'password',
      undefined,
      1,
      20,
      undefined,
    );
    expect(res.items).toEqual([]);
    expect(qb.where).not.toHaveBeenCalled();
  });

  it('findById lọc theo id trên dòng chưa xóa', async () => {
    const { service, qb } = build();
    await service.findById('o-1');
    expect(qb.andWhere).toHaveBeenCalledWith('o.id = :id', { id: 'o-1' });
  });
});
