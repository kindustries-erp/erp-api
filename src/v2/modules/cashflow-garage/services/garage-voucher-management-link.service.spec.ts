import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

import { internalFlowMeta } from '@/v2/core/flows/base';

import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import type { CashflowVoucherGarageCommandService } from '../services/cashflow-voucher-garage-command.service';
import type { GarageVoucherCaseSplitService } from '../services/garage-voucher-case-split.service';
import { memoryIdempotency, noNetting } from '../testing/voucher-flow.testing';
import { LOCK_MANAGEMENT_FOR_GARAGE_SQL } from '../helpers/garage-management-link.sql';
import type { GarageDebtsFlowEventsService } from './garage-debts-flow-events.service';
import {
  GarageVoucherManagementLinkService,
  assertGarageManagementLink,
  linkedManagementId,
  type ManagementRowForGarage,
} from './garage-voucher-management-link.service';

const voucher = (over: Partial<CashflowVoucherGarage> = {}) =>
  ({
    id: 'g1',
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount: '1000000.00',
    caseId: 'c1',
    cashflowManagementId: null,
    createdAt: new Date('2026-12-10T00:00:00Z'),
    ...over,
  }) as CashflowVoucherGarage;

const mgmt = (
  over: Partial<ManagementRowForGarage> = {},
): ManagementRowForGarage => ({
  id: 'm1',
  voucher_code: 'BNK-20261210-0001',
  source_type: 'BANK',
  voucher_type: 'RECEIPT',
  amount: 1_500_000,
  branch_id: 'b1',
  branch_ids: ['b1'],
  used_by_others: 0,
  ...over,
});

describe('assertGarageManagementLink', () => {
  it('hợp lệ: cùng chiều, cùng chi nhánh, còn đủ tiền', () => {
    expect(() =>
      assertGarageManagementLink(voucher(), mgmt(), 'b1'),
    ).not.toThrow();
    expect(() =>
      assertGarageManagementLink(
        voucher(),
        mgmt({ branch_id: null, branch_ids: [] }),
        'b9',
      ),
    ).not.toThrow();
  });

  it('phiếu hủy, sai chiều, khác chi nhánh: chặn', () => {
    expect(() =>
      assertGarageManagementLink(
        voucher({ status: 'CANCELLED' }),
        mgmt(),
        undefined,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertGarageManagementLink(
        voucher(),
        mgmt({ voucher_type: 'PAYMENT' }),
        undefined,
      ),
    ).toThrow('Phiếu thu chỉ gắn được dòng tiền thu');
    expect(() => assertGarageManagementLink(voucher(), mgmt(), 'b2')).toThrow(
      NotFoundException,
    );
  });

  it('đã gắn dòng khác: 409', () => {
    expect(() =>
      assertGarageManagementLink(
        voucher({ cashflowManagementId: 'm9' }),
        mgmt(),
        undefined,
      ),
    ).toThrow(ConflictException);
  });

  it('tổng phiếu gắn vượt số tiền dòng tiền: chặn', () => {
    expect(() =>
      assertGarageManagementLink(
        voucher(),
        mgmt({ used_by_others: 600_000 }),
        undefined,
      ),
    ).toThrow(/vượt số tiền/);
    expect(() =>
      assertGarageManagementLink(
        voucher(),
        mgmt({ used_by_others: 500_000 }),
        undefined,
      ),
    ).not.toThrow();
  });

  it('linkedManagementId chỉ đọc cột dòng tiền V2', () => {
    expect(linkedManagementId(voucher({ cashflowManagementId: 'a' }))).toBe(
      'a',
    );
    expect(linkedManagementId(voucher())).toBeNull();
  });
});

function setup(current = voucher(), rows: ManagementRowForGarage[] = [mgmt()]) {
  const query = jest.fn().mockResolvedValue(rows);
  const save = jest.fn((v: CashflowVoucherGarage) => Promise.resolve({ ...v }));
  const manager = {
    query,
    getRepository: () => ({ save }),
  } as unknown as EntityManager;
  const dataSource = {
    transaction: (cb: (m: EntityManager) => Promise<unknown>) => cb(manager),
  } as unknown as DataSource;
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const vouchers = { lock: jest.fn().mockResolvedValue(current) };
  const caseSplits = { caseIdsOf: jest.fn().mockResolvedValue(['c1']) };
  const service = new GarageVoucherManagementLinkService(
    dataSource,
    events as unknown as GarageDebtsFlowEventsService,
    memoryIdempotency(),
    noNetting(),
    vouchers as unknown as CashflowVoucherGarageCommandService,
    caseSplits as unknown as GarageVoucherCaseSplitService,
  );
  return { service, query, save, events, vouchers };
}

const META = internalFlowMeta('u1');

const balance = (used: number, adding: number) => ({
  ref: { type: 'CASHFLOW', id: 'm1', code: 'BNK-20261210-0001' },
  total: 1_500_000,
  used,
  adding,
  remaining: 1_500_000 - used - adding,
});

describe('GarageVoucherManagementLinkService', () => {
  it('link BANK: khóa phiếu rồi dòng tiền, ghi 2 cột, phát sự kiện sau commit', async () => {
    const { service, query, save, vouchers, events } = setup();
    const out = await service.link('b1', 'g1', 'm1', META);
    expect(vouchers.lock).toHaveBeenCalledWith(expect.anything(), 'g1', 'b1');
    expect(query).toHaveBeenCalledWith(LOCK_MANAGEMENT_FOR_GARAGE_SQL, [
      'm1',
      'g1',
    ]);
    expect(save.mock.calls[0][0]).toMatchObject({
      cashflowManagementId: 'm1',
    });
    expect(events.publish).toHaveBeenCalledWith([
      expect.objectContaining({
        documentId: 'g1',
        payload: { caseIds: ['c1'] },
      }),
    ]);
    expect(out).toMatchObject({
      operation: 'garage-voucher.link',
      data: { id: 'g1' },
      balances: [balance(0, 1_000_000)],
      issues: [],
    });
  });

  it('linkWithin: dùng transaction có sẵn, chỉ gom sự kiện qua emit', async () => {
    const { service, save, events } = setup();
    const manager = {
      query: jest.fn().mockResolvedValue([mgmt()]),
      getRepository: () => ({ save }),
    } as unknown as EntityManager;
    const emit = jest.fn();
    await service.linkWithin(manager, emit, 'b1', 'g1', 'm1');
    expect(save.mock.calls[0][0]).toMatchObject({ cashflowManagementId: 'm1' });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: 'g1' }),
    );
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('link CASH: cũng chỉ ghi cashflow_management_id', async () => {
    const { service, save } = setup(voucher(), [mgmt({ source_type: 'CASH' })]);
    await service.link(undefined, 'g1', 'm1', META);
    expect(save.mock.calls[0][0]).toMatchObject({ cashflowManagementId: 'm1' });
  });

  it('đã gắn đúng dòng này: idempotent, không ghi, không phát sự kiện', async () => {
    const { service, save, events } = setup(
      voucher({ cashflowManagementId: 'm1' }),
    );
    await service.link(undefined, 'g1', 'm1', META);
    expect(save).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('không có dòng tiền: 404, không ghi', async () => {
    const { service, save, events } = setup(voucher(), []);
    await expect(
      service.link(undefined, 'g1', 'm9', META),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(save).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('gỡ link: xóa cột dòng tiền; chưa gắn thì 404', async () => {
    const linked = setup(voucher({ cashflowManagementId: 'm1' }));
    await linked.service.unlink(undefined, 'g1', META);
    expect(linked.save.mock.calls[0][0]).toMatchObject({
      cashflowManagementId: null,
    });
    expect(linked.events.publish).toHaveBeenCalled();
    const bare = setup();
    await expect(bare.service.unlink(undefined, 'g1', META)).rejects.toThrow(
      'Phiếu chưa gắn dòng tiền',
    );
  });

  it('gắn lại, gỡ: phần của phiếu nằm ở used rồi trả lại bằng adding âm', async () => {
    const rows = [mgmt({ used_by_others: 200_000 })];
    const linked = () => setup(voucher({ cashflowManagementId: 'm1' }), rows);
    const again = await linked().service.link(undefined, 'g1', 'm1', META);
    expect(again.balances).toEqual([balance(1_200_000, 0)]);
    const removed = await linked().service.unlink(undefined, 'g1', META);
    expect(removed).toMatchObject({
      operation: 'garage-voucher.unlink',
      data: { cashflowManagementId: null },
      balances: [balance(1_200_000, -1_000_000)],
    });
  });

  it('gỡ khỏi dòng tiền đã xóa vẫn được, không có số dư', async () => {
    const { service } = setup(voucher({ cashflowManagementId: 'm1' }), []);
    const out = await service.unlink(undefined, 'g1', META);
    expect(out.balances).toEqual([]);
  });

  it('vượt số tiền: 400 kèm issues; chạy thử trả issues và số vượt, không phát sự kiện', async () => {
    const over = () => setup(voucher(), [mgmt({ used_by_others: 600_000 })]);
    const issues = [
      expect.objectContaining({
        code: 'MANAGEMENT_LINK_RULE',
        severity: 'error',
        message: expect.stringContaining('vượt số tiền'),
      }),
    ];
    await expect(
      over().service.link(undefined, 'g1', 'm1', META),
    ).rejects.toMatchObject({ status: 400, issues });
    const { service, save, events } = over();
    const tried = await service.link(undefined, 'g1', 'm1', {
      ...META,
      dryRun: true,
    });
    expect(tried).toMatchObject({
      dryRun: true,
      data: null,
      balances: [balance(600_000, 1_000_000)],
      issues,
    });
    expect(tried.balances[0].remaining).toBe(-100_000);
    expect(save).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('phiếu đang gắn dòng khác: 409, cả khi chạy thử', async () => {
    const { service } = setup(voucher({ cashflowManagementId: 'm9' }));
    await expect(
      service.link(undefined, 'g1', 'm1', { ...META, dryRun: true }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('gửi lại cùng khóa: trả kết quả cũ, không ghi lần hai', async () => {
    const { service, save, events } = setup();
    const meta = { ...META, idempotencyKey: 'k1' };
    await service.link(undefined, 'g1', 'm1', meta);
    const replay = await service.link(undefined, 'g1', 'm1', meta);
    expect(replay).toMatchObject({ replayed: true, data: { id: 'g1' } });
    expect(save).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledTimes(1);
  });
});
