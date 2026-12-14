import type { EntityManager } from 'typeorm';

import { LegacyNetoffBridgeAdapter } from '../legacy/legacy-netoff-bridge.adapter';
import {
  DELETE_LEGACY_PAIR_SQL,
  LOCK_LEGACY_TRANSACTIONS_SQL,
  LOCK_NETOFF_SOURCES_SQL,
  UPSERT_LEGACY_PAIR_SQL,
} from '../helpers/netoff-flow.sql';
import { CashflowNetoffSourceAdapter } from './cashflow-netoff-source.adapter';
import { toInvoiceNetoffTarget } from './invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from './netoff-ledger.adapter';

const invoice = (patch = {}) => ({
  id: 'i1',
  code: 'C26-1',
  cash_direction: 'IN' as const,
  total_amount: '100.30',
  tax_invoice_status: 1,
  is_deleted: false,
  offset_amount: '0.10',
  ...patch,
});

const voucher = (patch = {}) => ({
  id: 'v1',
  voucher_code: 'BNK-1',
  status: 'PAID',
  is_deleted: false,
  direction: 'IN' as const,
  amount: 500,
  ...patch,
});

describe('adapter hóa đơn', () => {
  it('số phải thanh toán = tổng − bù điều chỉnh, không lệch số thực', () => {
    expect(toInvoiceNetoffTarget(invoice())).toMatchObject({
      payable: 100.2,
      blockedReason: null,
    });
  });

  it.each([
    [{ tax_invoice_status: 4 }, 'thay thế'],
    [{ tax_invoice_status: 6 }, 'hủy'],
    [{ tax_invoice_status: 3 }, 'điều chỉnh'],
    [{ total_amount: -5 }, 'âm'],
    [{ is_deleted: true }, 'xóa'],
  ])('chặn %j', (patch, reason) => {
    expect(toInvoiceNetoffTarget(invoice(patch)).blockedReason).toContain(
      reason,
    );
  });
});

describe('adapter nguồn', () => {
  const run = (rows: object[], legacyIds: string[], description = '') => {
    const manager = {
      query: jest.fn((sql: string) => {
        if (sql === LOCK_NETOFF_SOURCES_SQL) return rows;
        if (sql === LOCK_LEGACY_TRANSACTIONS_SQL) {
          return legacyIds.map((id) => ({ id }));
        }
        return [{ description }];
      }),
    } as unknown as EntityManager;
    return new CashflowNetoffSourceAdapter().lock(manager, ['v1']);
  };

  it('dòng đã thu chi, có dòng V1 thì cấn được', async () => {
    await expect(run([voucher()], ['v1'])).resolves.toMatchObject([
      { direction: 'IN', amount: 500, blockedReason: null },
    ]);
  });

  it.each([
    [voucher({ is_deleted: true }), ['v1'], 'xóa'],
    [voucher({ status: 'CANCELLED' }), ['v1'], 'hủy'],
    [voucher(), [], 'chưa đồng bộ'],
  ])('chặn %#', async (row, legacy, reason) => {
    const [source] = await run([row], legacy);
    expect(source.blockedReason).toContain(reason);
  });
});

describe('cầu sang V1', () => {
  it('soi tổng còn hiệu lực của cặp; tổng 0 thì chỉ xóa', async () => {
    const calls: [string, unknown[]][] = [];
    let active: { amount: string }[] = [{ amount: '0.10' }, { amount: '0.20' }];
    const manager = {
      find: jest.fn(async () => active),
      query: jest.fn(async (sql: string, params: unknown[]) => {
        calls.push([sql, params]);
      }),
    } as unknown as EntityManager;
    const bridge = new LegacyNetoffBridgeAdapter(new NetoffLedgerAdapter());
    const pair = { sourceId: 'v1', targetType: 'INVOICE', targetId: 'i1' };

    await bridge.mirror(manager, [pair]);
    expect(calls).toEqual([
      [DELETE_LEGACY_PAIR_SQL, ['v1', 'i1', 0.3]],
      [UPSERT_LEGACY_PAIR_SQL, ['v1', 'i1', 0.3]],
    ]);

    calls.length = 0;
    active = [];
    await bridge.mirror(manager, [pair]);
    expect(calls).toEqual([[DELETE_LEGACY_PAIR_SQL, ['v1', 'i1', 0]]]);
  });

  it('cặp lệch: đảo dòng sổ cũ rồi ghi một dòng LEGACY bằng tổng V1', async () => {
    const reverse = jest.fn();
    const save = jest.fn();
    const manager = {
      query: jest.fn(async () => [
        {
          source_id: 'v1',
          target_id: 'i1',
          legacy_amount: 70,
          ledger_amount: 90,
          ledger_ids: ['a1'],
        },
      ]),
      create: (_e: unknown, row: object) => row,
      save,
    } as unknown as EntityManager;
    const bridge = new LegacyNetoffBridgeAdapter({
      reverse,
    } as unknown as NetoffLedgerAdapter);

    const synced = await bridge.syncBeforeWrite(manager, {
      sourceIds: ['v1'],
      targetIds: new Map([['INVOICE', ['i1']]]),
    });

    expect(synced).toBe(1);
    expect(reverse).toHaveBeenCalledWith(manager, ['a1'], expect.anything());
    expect(save.mock.calls[0][1]).toMatchObject({
      amount: '70.00',
      origin: 'LEGACY',
      pool: 'INVOICE',
    });
  });
});

describe('sổ cấn trừ', () => {
  it('lô lớn được chèn theo từng khối 500 dòng', async () => {
    const save = jest.fn(async () => []);
    const manager = {
      create: (_: unknown, value: object) => value,
      find: jest.fn(async () => [{ id: 'a1' }]),
      update: jest.fn(),
      save,
    } as unknown as EntityManager;
    const ledger = new NetoffLedgerAdapter();

    await ledger.apply(manager, [{ amount: 1 } as never]);
    await ledger.reverse(manager, ['a1'], { actorId: null, reason: null });

    expect(save.mock.calls.map((call: unknown[]) => call[2])).toEqual([
      { chunk: 500 },
      { chunk: 500 },
    ]);
  });
});
