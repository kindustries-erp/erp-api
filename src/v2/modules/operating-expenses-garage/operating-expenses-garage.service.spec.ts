import { NotFoundException } from '@nestjs/common';

import { OperatingExpenseGarage } from './entities/operating-expense-garage.entity';
import { OperatingExpensesGarageService } from './operating-expenses-garage.service';
import { OperatingExpenseGarageCommandService } from './services/operating-expense-garage-command.service';
import { OperatingExpenseGarageQueryService } from './services/operating-expense-garage-query.service';
import { OperatingExpenseGarageRecurrenceService } from './services/operating-expense-garage-recurrence.service';
import { OperatingExpenseGarageProjectorService } from './services/operating-expense-garage-projector.service';

const entity = (over: Partial<OperatingExpenseGarage> = {}) =>
  Object.assign(new OperatingExpenseGarage(), {
    id: 'o-1',
    periodYear: 2026,
    periodMonth: 11,
    periodStart: '2026-11-01',
    categoryKey: 'KHAC',
    categoryName: 'Khác',
    amount: '10.00',
    ojAmount: '0.00',
    branchIds: [],
    extraData: {},
    ...over,
  });

function build(found: OperatingExpenseGarage | null = entity()) {
  const query = {
    findAll: jest.fn().mockResolvedValue({
      items: [entity()],
      total: 1,
      page: 1,
      pageSize: 20,
      summaries: { amount: null },
    }),
    findById: jest.fn().mockResolvedValue(found),
    findBranches: jest.fn().mockResolvedValue(new Map()),
  };
  const command = {
    create: jest.fn(),
    update: jest.fn(),
    softDelete: jest.fn(),
  };
  const projector = {
    syncAll: jest.fn().mockResolvedValue({ upserted: 3, deleted: 1 }),
  };
  const recurrence = {
    apply: jest.fn().mockResolvedValue({ updated: 1, created: 0, total: 1 }),
  };
  const service = new OperatingExpensesGarageService(
    query as unknown as OperatingExpenseGarageQueryService,
    command as unknown as OperatingExpenseGarageCommandService,
    recurrence as unknown as OperatingExpenseGarageRecurrenceService,
    projector as unknown as OperatingExpenseGarageProjectorService,
  );
  return { service, query, command, recurrence, projector };
}

describe('OperatingExpensesGarageService (facade)', () => {
  it('findAll trả {items, pagination, summaries} và truyền chi nhánh header', async () => {
    const { service, query } = build();
    const res = await service.findAll({} as never, 'b-1');
    expect(query.findAll).toHaveBeenCalledWith({}, 'b-1');
    expect(res.items[0]).toMatchObject({ id: 'o-1', period: '11/2026' });
    expect(res.pagination).toMatchObject({ total: 1, page: 1 });
    expect(res.summaries).toEqual({ amount: null });
  });

  it('id không tồn tại trả 404', async () => {
    const { service } = build(null);
    await expect(service.findOne('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.remove('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('create có lặp tháng kèm hạn thì trải this_and_future', async () => {
    const { service, command, recurrence } = build();
    const created = entity({
      recurrenceType: 'monthly' as never,
      recurrenceUntilYear: 2027,
      recurrenceUntilMonth: 2,
    });
    command.create.mockResolvedValue(created);
    await service.create({} as never, 'u-1');
    expect(recurrence.apply).toHaveBeenCalledWith(
      created,
      { scope: 'this_and_future' },
      'u-1',
    );
  });

  it('create không lặp thì không gọi recurrence', async () => {
    const { service, command, recurrence } = build();
    command.create.mockResolvedValue(entity());
    await service.create({} as never);
    expect(recurrence.apply).not.toHaveBeenCalled();
  });

  it('sync đổi kỳ YYYY-MM sang khoảng cho projector', async () => {
    const { service, projector } = build();
    const res = await service.sync({
      periodFrom: '2026-01',
      periodTo: '2026-12',
    });
    expect(projector.syncAll).toHaveBeenCalledWith({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 12 },
    });
    expect(res.data).toEqual({ upserted: 3, deleted: 1 });
    await service.sync({});
    expect(projector.syncAll).toHaveBeenLastCalledWith({
      from: undefined,
      to: undefined,
    });
  });
});
