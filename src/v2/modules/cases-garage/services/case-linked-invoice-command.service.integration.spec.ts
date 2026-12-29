import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { internalFlowMeta } from '@/v2/core/flows/base';
import { memoryIdempotency } from '@/v2/modules/cashflow-garage/testing/voucher-flow.testing';

import { CaseGarage } from '../entities/case-garage.entity';
import { CaseInvoiceLinkGarage } from '../entities/case-invoice-link-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { CaseLinkedInvoiceCommandService } from './case-linked-invoice-command.service';

const CASE = 'case-1';
const META = internalFlowMeta('u1');
type Row = Record<string, unknown>;
const INVOICES = [
  { id: 'out1', direction: 'OUT', isDeleted: false, active: true },
  { id: 'out2', direction: 'OUT', isDeleted: false, active: true },
  { id: 'in1', direction: 'IN', isDeleted: false, active: true },
];

/**
 * Kho giả cho `case_invoice_links_garage` và `cases_garage`, chạy writer và luật OJ thật. Transaction giả trả kho về bản chép khi callback ném lỗi.
 */
function setup(
  opts: {
    classification?: string;
    links?: Row[];
    origin?: CaseOrigin;
    failCaseWrite?: boolean;
    /** Hóa đơn còn cấn vào khoản nợ của phiếu. */
    allocatedInvoiceId?: string;
  } = {},
) {
  const classification = opts.classification ?? 'OJ';
  let db = {
    caseGarage: {
      id: CASE,
      classification,
      excludeFromDebt: true,
      sourceSnapshot: { excludeFromDebt: true },
      overrides: { excludeFromDebt: true, licensePlate: true },
    } as Row,
    links: (opts.links ?? []) as Row[],
  };
  const events: string[] = [];
  const match = (r: Row, where: Row) =>
    Object.entries(where).every(([k, v]) =>
      v && typeof v === 'object' && '_value' in (v as Row)
        ? (v as { _value: unknown[] })._value.includes(r[k])
        : r[k] === v,
    );
  const m = {
    query: jest.fn((sql: string, [arg]: [unknown]) => {
      if (sql.includes('FROM finance_invoices WHERE id = ANY')) {
        return Promise.resolve(
          INVOICES.filter((i) => (arg as string[]).includes(i.id)),
        );
      }
      if (sql.includes('finance_netoff_allocations')) {
        return Promise.resolve(arg === opts.allocatedInvoiceId ? [{}] : []);
      }
      // ACTIVE_OUT_INVOICE_EXISTS_SQL của luật OJ V2.
      const has = db.links.some(
        (l) =>
          l.caseId === arg &&
          l.linkType === 'OUT' &&
          INVOICES.find((i) => i.id === l.invoiceId)?.active,
      );
      return Promise.resolve([{ has }]);
    }),
    findOne: jest.fn((entity: unknown, o: { where: Row }) =>
      Promise.resolve(
        entity === CaseInvoiceLinkGarage
          ? (db.links.find((r) => match(r, o.where)) ?? null)
          : null,
      ),
    ),
    find: jest.fn((_e: unknown, o: { where: Row }) =>
      Promise.resolve(db.links.filter((r) => match(r, o.where))),
    ),
    create: jest.fn((_e: unknown, v: Row) => ({ ...v })),
    save: jest.fn((_e: unknown, v: Row) => {
      const row = { id: `l-${v.invoiceId as string}`, ...v };
      db.links.push(row);
      return Promise.resolve(row);
    }),
    update: jest.fn((entity: unknown, _w: unknown, patch: Row) => {
      if (entity === CaseGarage) {
        if (opts.failCaseWrite) return Promise.reject(new Error('lỗi ghi V2'));
        db.caseGarage = { ...db.caseGarage, ...patch };
      }
      return Promise.resolve({ affected: 1 });
    }),
    delete: jest.fn((entity: unknown, where: Row) => {
      expect(entity).toBe(CaseInvoiceLinkGarage);
      const before = db.links.length;
      db.links = db.links.filter((r) => !match(r, where));
      return Promise.resolve({ affected: before - db.links.length });
    }),
  };
  const dataSource = {
    transaction: jest.fn(async (run: (x: unknown) => Promise<unknown>) => {
      const copy = structuredClone(db);
      try {
        const out = await run(m);
        events.push('commit');
        return out;
      } catch (e) {
        db = copy;
        events.push('rollback');
        throw e;
      }
    }),
  };
  const current = () => ({
    ...db.caseGarage,
    origin: opts.origin ?? CaseOrigin.KGARA_SYNC,
  });
  const cases = { findOwned: jest.fn(() => Promise.resolve(current())) };
  const projectCase = jest.fn(() => {
    events.push('ledger');
    return Promise.resolve();
  });
  const service = new CaseLinkedInvoiceCommandService(
    dataSource as never,
    memoryIdempotency(),
    cases as never,
    { get: () => ({ refreshCaseDebts: projectCase }) } as never,
  );
  return {
    service,
    events,
    cases,
    db: () => db,
    projectCase,
    m,
    transaction: dataSource.transaction,
  };
}

const link = (invoiceId: string, linkType = 'OUT') => ({
  id: `l-${invoiceId}`,
  caseId: CASE,
  invoiceId,
  linkType,
});

describe('CaseLinkedInvoiceCommandService (kho giả, writer và luật OJ thật)', () => {
  it('OJ gắn hóa đơn đầu ra đầu tiên: vào công nợ, sổ nợ sau commit', async () => {
    const t = setup();
    const { data: result } = await t.service.link(
      'b1',
      CASE,
      [{ invoiceId: 'out1' }],
      META,
    );
    expect(result.created).toHaveLength(1);
    expect(result.excludeFromDebt).toBe(false);
    expect(t.cases.findOwned).toHaveBeenCalledWith(
      expect.anything(),
      'b1',
      CASE,
      true,
    );
    expect(t.db().caseGarage).toMatchObject({
      excludeFromDebt: false,
      sourceSnapshot: { excludeFromDebt: false },
      overrides: { licensePlate: true },
    });
    expect(t.db().caseGarage.overrides).not.toHaveProperty('excludeFromDebt');
    expect(t.events).toEqual(['commit', 'ledger']);
  });

  it('gắn hóa đơn đầu vào cho OJ: cờ không đổi, không gọi sổ nợ', async () => {
    const t = setup();
    const { data: result } = await t.service.link(
      undefined,
      CASE,
      [{ invoiceId: 'in1', linkType: 'IN' }],
      META,
    );
    expect(result.excludeFromDebt).toBeNull();
    expect(t.db().caseGarage.excludeFromDebt).toBe(true);
    expect(t.projectCase).not.toHaveBeenCalled();
  });

  it('hóa đơn đã gắn thì bỏ qua, không tính lại cờ', async () => {
    const t = setup({ links: [link('out1')] });
    const { data: result } = await t.service.link(
      undefined,
      CASE,
      [{ invoiceId: 'out1' }],
      META,
    );
    expect(result).toEqual({
      created: [],
      skippedInvoiceIds: ['out1'],
      excludeFromDebt: null,
    });
    expect(t.projectCase).not.toHaveBeenCalled();
  });

  it('phiếu không phải OJ: gắn được, cờ không đổi', async () => {
    const t = setup({ classification: 'SUA_CHUA' });
    const { data: result } = await t.service.link(
      undefined,
      CASE,
      [{ invoiceId: 'out1' }],
      META,
    );
    expect(result.created).toHaveLength(1);
    expect(result.excludeFromDebt).toBeNull();
  });

  it('gỡ hóa đơn đầu ra cuối cùng của OJ: ra khỏi công nợ', async () => {
    const t = setup({ links: [link('out1')] });
    t.db().caseGarage.excludeFromDebt = false;
    const { data: result } = await t.service.unlink(
      undefined,
      CASE,
      'l-out1',
      META,
    );
    expect(result.removed).toMatchObject({ id: 'l-out1', invoiceId: 'out1' });
    expect(result.excludeFromDebt).toBe(true);
    expect(t.db().links).toEqual([]);
    expect(t.db().caseGarage.excludeFromDebt).toBe(true);
    expect(t.events).toEqual(['commit', 'ledger']);
  });

  it('gỡ một trong hai hóa đơn đầu ra: vẫn trong công nợ, không gọi sổ nợ', async () => {
    const t = setup({ links: [link('out1'), link('out2')] });
    t.db().caseGarage.excludeFromDebt = false;
    const { data: result } = await t.service.unlink(
      undefined,
      CASE,
      'l-out1',
      META,
    );
    expect(result.excludeFromDebt).toBeNull();
    expect(t.projectCase).not.toHaveBeenCalled();
  });

  it('liên kết không thuộc phiếu thì 404', async () => {
    const t = setup();
    await expect(
      t.service.unlink(undefined, CASE, 'l-khac', META),
    ).rejects.toThrow(NotFoundException);
  });

  it('lỗi khi ghi cờ V2 thì hoàn tác cả liên kết, không gọi sổ nợ', async () => {
    const t = setup({ failCaseWrite: true });
    const before = structuredClone(t.db());
    await expect(
      t.service.link(undefined, CASE, [{ invoiceId: 'out1' }], META),
    ).rejects.toThrow('lỗi ghi V2');
    expect(t.db()).toEqual(before);
    expect(t.events).toEqual(['rollback']);
  });

  it('hóa đơn ngược chiều bị chặn, không ghi gì', async () => {
    const t = setup();
    await expect(
      t.service.link(undefined, CASE, [{ invoiceId: 'in1' }], META),
    ).rejects.toThrow(BadRequestException);
    expect(t.db().links).toEqual([]);
  });

  it('phiếu tạo ở V2 (NATIVE) OJ: gắn được, ghi thẳng cờ công nợ, không đụng snapshot/sửa đè', async () => {
    const t = setup({ origin: CaseOrigin.NATIVE });
    t.db().caseGarage.sourceSnapshot = null;
    t.db().caseGarage.overrides = null;
    const { data: result } = await t.service.link(
      undefined,
      CASE,
      [{ invoiceId: 'out1' }],
      META,
    );
    expect(result.created).toHaveLength(1);
    expect(result.excludeFromDebt).toBe(false);
    expect(t.db().caseGarage).toMatchObject({
      excludeFromDebt: false,
      sourceSnapshot: null,
      overrides: null,
    });
    expect(t.events).toEqual(['commit', 'ledger']);
  });

  it('linkInTransaction dùng transaction của người gọi; sổ nợ chỉ dựng khi gọi afterCommit', async () => {
    const t = setup();
    const result = await t.service.linkInTransaction(
      t.m as never,
      undefined,
      CASE,
      [{ invoiceId: 'out1' }],
    );
    expect(result.excludeFromDebt).toBe(false);
    expect(t.transaction).not.toHaveBeenCalled();
    expect(t.projectCase).not.toHaveBeenCalled();
    await t.service.afterCommit(CASE, result);
    expect(t.projectCase).toHaveBeenCalledTimes(1);
  });

  it('hóa đơn còn cấn vào khoản nợ thì không gỡ được, liên kết giữ nguyên', async () => {
    const t = setup({
      links: [link('out1'), link('out2')],
      allocatedInvoiceId: 'out1',
    });
    await expect(t.service.unlink('b1', CASE, 'l-out1', META)).rejects.toThrow(
      ConflictException,
    );
    expect(t.db().links).toHaveLength(2);
    expect(t.events).toEqual(['rollback']);
    await t.service.unlink('b1', CASE, 'l-out2', META);
    expect(t.db().links).toHaveLength(1);
  });

  it('gửi lặp cùng khóa: trả kết quả cũ, không gắn và không dựng sổ nợ lần hai', async () => {
    const t = setup();
    const meta = { ...META, idempotencyKey: 'k1' };
    const items = [{ invoiceId: 'out1' }];
    const first = await t.service.link('b1', CASE, items, meta);
    const again = await t.service.link('b1', CASE, items, meta);
    expect(again).toEqual({ ...first, replayed: true });
    expect(t.db().links).toHaveLength(1);
    expect(t.projectCase).toHaveBeenCalledTimes(1);
  });

  it('chạy thử: trả kết quả rồi trả lại dữ liệu, không dựng sổ nợ', async () => {
    const t = setup();
    const out = await t.service.link('b1', CASE, [{ invoiceId: 'out1' }], {
      ...META,
      dryRun: true,
    });
    expect(out).toMatchObject({
      dryRun: true,
      data: { excludeFromDebt: false },
    });
    expect(t.db().links).toEqual([]);
    expect(t.projectCase).not.toHaveBeenCalled();
  });
});
