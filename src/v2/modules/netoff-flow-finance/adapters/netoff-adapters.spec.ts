import type { EntityManager } from 'typeorm';

import { LOCK_NETOFF_SOURCES_SQL } from '../helpers/netoff-flow.sql';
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
  const run = (rows: object[]) => {
    const manager = {
      query: jest.fn((sql: string) =>
        sql === LOCK_NETOFF_SOURCES_SQL ? rows : [],
      ),
    } as unknown as EntityManager;
    return new CashflowNetoffSourceAdapter().lock(manager, ['v1']);
  };

  it('dòng đã thu chi thì cấn được, không cần bản sao V1', async () => {
    await expect(run([voucher()])).resolves.toMatchObject([
      { direction: 'IN', amount: 500, blockedReason: null },
    ]);
  });

  it.each([
    [voucher({ is_deleted: true }), 'xóa'],
    [voucher({ status: 'CANCELLED' }), 'hủy'],
    [voucher({ description: 'NGUYEN NGOC HUY chuyen khoan' }), 'vay vốn'],
  ])('chặn %#', async (row, reason) => {
    const [source] = await run([row]);
    expect(source.blockedReason).toContain(reason);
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
