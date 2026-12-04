import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';

import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import { OperatingExpenseGarageRecurrenceService } from './operating-expense-garage-recurrence.service';

const row = (over: Partial<OperatingExpenseGarage> = {}) =>
  Object.assign(new OperatingExpenseGarage(), {
    id: 'r-1',
    periodYear: 2026,
    periodMonth: 11,
    periodStart: '2026-11-01',
    categoryKey: 'THUE_MAT_BANG',
    categoryName: 'Thuê mặt bằng',
    costGroup: OpexCostGroup.OPEX,
    amount: '20000000.00',
    ojAmount: '0.00',
    note: null,
    recurrenceType: null,
    recurrenceUntilYear: null,
    recurrenceUntilMonth: null,
    recurrenceAnchorId: null,
    source: OpexSource.KGARA_V1,
    sourceCashflowVoucherId: null,
    branchIds: ['b-1'],
    extraData: {},
    isDeleted: false,
    ...over,
  });

/** `existingByMonth`: dòng đã có theo tháng (key `YYYY-M`). */
function build(existingByMonth: Record<string, OperatingExpenseGarage> = {}) {
  const saved: OperatingExpenseGarage[] = [];
  let lastParams: Record<string, unknown> = {};
  const qb: Record<string, jest.Mock> = {};
  for (const name of ['where', 'andWhere', 'orderBy']) {
    qb[name] = jest.fn((_sql: string, params?: Record<string, unknown>) => {
      if (params) lastParams = { ...lastParams, ...params };
      return qb;
    });
  }
  qb.getOne = jest.fn(() => {
    const hit =
      existingByMonth[`${String(lastParams.y)}-${String(lastParams.m)}`];
    lastParams = {};
    return Promise.resolve(hit ?? null);
  });
  const txRepo = {
    createQueryBuilder: jest.fn(() => qb),
    create: jest.fn((v: object) =>
      Object.assign(new OperatingExpenseGarage(), v),
    ),
    save: jest.fn((v: OperatingExpenseGarage) => {
      saved.push(v);
      return Promise.resolve(v);
    }),
  };
  const manager = {
    query: jest.fn().mockResolvedValue([{ id: 'b-1' }]),
    getRepository: jest.fn(() => txRepo),
  };
  const repo = {
    manager: {
      query: jest.fn().mockResolvedValue([{ id: 'b-1' }]),
      transaction: jest.fn((fn: (m: typeof manager) => unknown) => fn(manager)),
    },
  };
  const service = new OperatingExpenseGarageRecurrenceService(
    repo as unknown as Repository<OperatingExpenseGarage>,
  );
  return { service, manager, saved };
}

describe('OperatingExpenseGarageRecurrenceService', () => {
  it('scope this chỉ lưu dòng hiện tại, vẫn khóa theo neo', async () => {
    const { service, manager, saved } = build();
    const res = await service.apply(row(), {
      scope: 'this',
      amount: '21000000',
    });
    expect(res).toEqual({ updated: 1, created: 0, total: 1, anchorId: 'r-1' });
    expect(saved).toHaveLength(1);
    expect(saved[0].amount).toBe('21000000');
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['opex-garage-recurrence:r-1'],
    );
  });

  it('this_and_future: tạo tháng mới (NATIVE, cùng chi nhánh, neo), cập nhật tháng đã có, bỏ dòng phiếu chi', async () => {
    const dec = row({ id: 'd-12', periodMonth: 12, amount: '1.00' });
    const jan = row({
      id: 'd-01',
      periodYear: 2027,
      periodMonth: 1,
      sourceCashflowVoucherId: 'v-1',
    });
    const { service, saved } = build({ '2026-12': dec, '2027-1': jan });
    const res = await service.apply(
      row(),
      {
        scope: 'this_and_future',
        recurrenceUntilYear: 2027,
        recurrenceUntilMonth: 3,
      },
      'u-1',
    );
    expect(res).toEqual({ updated: 2, created: 2, total: 4, anchorId: 'r-1' });
    expect(dec).toMatchObject({
      amount: '20000000.00',
      recurrenceAnchorId: 'r-1',
      updatedBy: 'u-1',
    });
    expect(jan.recurrenceAnchorId).toBeNull();
    const createdRows = saved.filter((s) => !['r-1', 'd-12'].includes(s.id));
    expect(createdRows.map((s) => s.periodStart)).toEqual([
      '2027-02-01',
      '2027-03-01',
    ]);
    expect(createdRows[0]).toMatchObject({
      source: OpexSource.NATIVE,
      branchIds: ['b-1'],
      recurrenceAnchorId: 'r-1',
      recurrenceUntilYear: 2027,
      recurrenceUntilMonth: 3,
      recurrenceType: 'monthly',
    });
  });

  it('dùng neo sẵn có khi dòng đã thuộc một chuỗi', async () => {
    const { service } = build();
    const res = await service.apply(row({ recurrenceAnchorId: 'a-0' }), {
      scope: 'this',
    });
    expect(res.anchorId).toBe('a-0');
  });

  it('chặn dòng phiếu chi, hoa hồng tự tính, OJ vượt số tiền', async () => {
    const { service } = build();
    await expect(
      service.apply(row({ sourceCashflowVoucherId: 'v-1' }), { scope: 'this' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.apply(row(), { scope: 'this', categoryKey: 'HOA_HONG_DV' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.apply(row(), { scope: 'this', ojAmount: '30000000' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
