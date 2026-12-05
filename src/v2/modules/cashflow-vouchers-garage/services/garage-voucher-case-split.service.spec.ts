import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { GarageVoucherCaseSplitService } from './garage-voucher-case-split.service';

type Row = {
  id: string;
  voucherId: string;
  caseId: string;
  amount: string;
  sortOrder: number;
  isDeleted: boolean;
  createdAt: Date;
};

/** Repo giả của bảng chia: find/update/save/create đủ cho service. */
function fakeManager(rows: Row[] = []) {
  let seq = rows.length;
  const repo = {
    find: jest.fn(({ where }: { where: Partial<Row> }) =>
      Promise.resolve(
        rows
          .filter(
            (r) =>
              r.voucherId === where.voucherId &&
              r.isDeleted === where.isDeleted,
          )
          .sort((a, b) => a.sortOrder - b.sortOrder),
      ),
    ),
    update: jest.fn((where: Partial<Row>, patch: Partial<Row>) => {
      rows
        .filter(
          (r) =>
            r.voucherId === where.voucherId && r.isDeleted === where.isDeleted,
        )
        .forEach((r) => Object.assign(r, patch));
      return Promise.resolve();
    }),
    create: jest.fn((v: Partial<Row>) => v),
    save: jest.fn((v: Partial<Row>) => {
      rows.push({
        id: `s${++seq}`,
        isDeleted: false,
        createdAt: new Date(),
        ...v,
      } as Row);
      return Promise.resolve(v);
    }),
  };
  return {
    rows,
    manager: { getRepository: () => repo } as unknown as EntityManager,
  };
}

const voucher = (over: Partial<CashflowVoucherGarage> = {}) =>
  ({
    id: 'v1',
    caseId: 'c1',
    amount: '500000.00',
    ...over,
  }) as CashflowVoucherGarage;

describe('GarageVoucherCaseSplitService', () => {
  const svc = new GarageVoucherCaseSplitService();
  const splits = [
    { caseId: 'c1', amount: 200000 },
    { caseId: 'c2', amount: 300000 },
  ];

  it('planCreate: phiếu DV đầu là caseId chính; không chia thì giữ caseId', () => {
    expect(svc.planCreate({ amount: 500000, caseSplits: splits })).toEqual({
      caseId: 'c1',
      splits,
    });
    expect(svc.planCreate({ amount: 1, caseId: 'c9' })).toEqual({
      caseId: 'c9',
      splits: [],
    });
    expect(() =>
      svc.planCreate({ amount: 400000, caseSplits: splits }),
    ).toThrow(BadRequestException);
  });

  it('replace ghi theo thứ tự, lần sau xóa mềm dòng cũ; sharesOf theo dòng chia', async () => {
    const { manager, rows } = fakeManager();
    await svc.replace(manager, 'v1', splits);
    await svc.replace(manager, 'v1', [{ caseId: 'c3', amount: 100000 }]);
    expect(rows.filter((r) => r.isDeleted)).toHaveLength(2);
    expect(await svc.sharesOf(manager, voucher())).toEqual([
      { id: 's3', caseId: 'c3', amount: 100000, splitId: 's3' },
    ]);
  });

  it('sharesOf không có dòng chia: cả phiếu vào caseId; không caseId thì rỗng', async () => {
    const { manager } = fakeManager();
    expect(await svc.sharesOf(manager, voucher())).toEqual([
      { caseId: 'c1', amount: 500000, splitId: null },
    ]);
    expect(await svc.caseIdsOf(manager, voucher({ caseId: null }))).toEqual([]);
  });

  it('planUpdate: gửi caseSplits thì thay; chỉ đổi caseId thì bỏ chia; giảm số tiền dưới tổng chia → 400', async () => {
    const { manager } = fakeManager();
    await svc.replace(manager, 'v1', splits);
    expect(
      await svc.planUpdate(manager, voucher(), {
        caseSplits: [{ caseId: 'c2', amount: 1 }],
      }),
    ).toEqual({ caseId: 'c2', splits: [{ caseId: 'c2', amount: 1 }] });
    expect(await svc.planUpdate(manager, voucher(), { caseId: 'c5' })).toEqual({
      caseId: 'c5',
      splits: [],
    });
    expect(
      await svc.planUpdate(manager, voucher(), { amount: 600000 }),
    ).toEqual({});
    await expect(
      svc.planUpdate(manager, voucher(), { amount: 400000 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('planUpdate phiếu không chia: không đổi gì', async () => {
    const { manager } = fakeManager();
    expect(
      await svc.planUpdate(manager, voucher(), { amount: 1, caseId: 'c2' }),
    ).toEqual({});
  });
});
