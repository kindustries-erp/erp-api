import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

import type { CashflowVoucherGarage } from '../../cashflow-vouchers-garage/entities/cashflow-voucher-garage.entity';
import type { CashflowVoucherGarageCommandService } from '../../cashflow-vouchers-garage/services/cashflow-voucher-garage-command.service';
import type { GarageVoucherCaseSplitService } from '../../cashflow-vouchers-garage/services/garage-voucher-case-split.service';
import { LOCK_MANAGEMENT_FOR_GARAGE_SQL } from '../helpers/garage-management-link.sql';
import type { LegacyKgaraMirrorService } from '../legacy/legacy-kgara-mirror.service';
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
    erpBankTransactionId: null,
    erpCashVoucherId: null,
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

  it('đã gắn dòng khác (kể cả cột V1 cũ): 409', () => {
    expect(() =>
      assertGarageManagementLink(
        voucher({ erpBankTransactionId: 'm9' }),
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

  it('linkedManagementId ưu tiên cột v2 rồi tới cột V1', () => {
    expect(
      linkedManagementId(
        voucher({ cashflowManagementId: 'a', erpBankTransactionId: 'b' }),
      ),
    ).toBe('a');
    expect(linkedManagementId(voucher({ erpCashVoucherId: 'c' }))).toBe('c');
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
  const mirror = { mirrorVoucher: jest.fn().mockResolvedValue(undefined) };
  const caseSplits = { caseIdsOf: jest.fn().mockResolvedValue(['c1']) };
  const service = new GarageVoucherManagementLinkService(
    dataSource,
    events as unknown as GarageDebtsFlowEventsService,
    vouchers as unknown as CashflowVoucherGarageCommandService,
    mirror as unknown as LegacyKgaraMirrorService,
    caseSplits as unknown as GarageVoucherCaseSplitService,
  );
  return { service, query, save, events, vouchers, mirror };
}

describe('GarageVoucherManagementLinkService', () => {
  it('link BANK: khóa phiếu rồi dòng tiền, ghi 2 cột, mirror, phát sự kiện sau commit', async () => {
    const { service, query, save, vouchers, mirror, events } = setup();
    const row = await service.link('b1', 'g1', 'm1', 'u1');
    expect(vouchers.lock).toHaveBeenCalledWith(expect.anything(), 'g1', 'b1');
    expect(query).toHaveBeenCalledWith(LOCK_MANAGEMENT_FOR_GARAGE_SQL, [
      'm1',
      'g1',
    ]);
    expect(save.mock.calls[0][0]).toMatchObject({
      cashflowManagementId: 'm1',
      erpBankTransactionId: 'm1',
      erpCashVoucherId: null,
    });
    expect(mirror.mirrorVoucher).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ cashflowManagementId: 'm1' }),
      { actorId: 'u1' },
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: 'g1',
        payload: { caseIds: ['c1'] },
      }),
    );
    expect(row.id).toBe('g1');
  });

  it('link CASH: ghi cột sổ quỹ, xóa cột sao kê', async () => {
    const { service, save } = setup(voucher(), [mgmt({ source_type: 'CASH' })]);
    await service.link(undefined, 'g1', 'm1', null);
    expect(save.mock.calls[0][0]).toMatchObject({
      erpBankTransactionId: null,
      erpCashVoucherId: 'm1',
    });
  });

  it('đã gắn đúng dòng này: idempotent, không ghi, không mirror', async () => {
    const { service, save, mirror } = setup(
      voucher({ cashflowManagementId: 'm1', erpBankTransactionId: 'm1' }),
    );
    await service.link(undefined, 'g1', 'm1', null);
    expect(save).not.toHaveBeenCalled();
    expect(mirror.mirrorVoucher).not.toHaveBeenCalled();
  });

  it('không có dòng tiền: 404, không ghi', async () => {
    const { service, save, events } = setup(voucher(), []);
    await expect(
      service.link(undefined, 'g1', 'm9', null),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(save).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('gỡ link: xóa cả 3 cột rồi mirror; chưa gắn thì 404', async () => {
    const linked = setup(
      voucher({ cashflowManagementId: 'm1', erpBankTransactionId: 'm1' }),
    );
    await linked.service.unlink(undefined, 'g1', 'u1');
    expect(linked.save.mock.calls[0][0]).toMatchObject({
      cashflowManagementId: null,
      erpBankTransactionId: null,
      erpCashVoucherId: null,
    });
    expect(linked.mirror.mirrorVoucher).toHaveBeenCalled();
    const bare = setup();
    await expect(bare.service.unlink(undefined, 'g1', null)).rejects.toThrow(
      'Phiếu chưa gắn dòng tiền',
    );
  });
});
