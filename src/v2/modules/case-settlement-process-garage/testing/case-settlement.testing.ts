import type { FlowCommandMeta } from '@/v2/core/flows/base';
import type { NetoffCommand } from '@/v2/core/flows/netoff';
import { memoryIdempotency } from '@/v2/modules/cashflow-garage/testing/voucher-flow.testing';

import {
  CASE_DEBT_IDS_SQL,
  LOCK_SETTLEMENT_LINES_SQL,
  SETTLEMENT_CASH_SQL,
  SETTLEMENT_DEBT_SQL,
  SETTLEMENT_INVOICE_ROOM_SQL,
  SETTLEMENT_INVOICES_SQL,
  SETTLEMENT_LINES_SQL,
  SETTLEMENT_NETTINGS_SQL,
  SETTLEMENT_STATEMENTS_SQL,
} from '../helpers/case-settlement.sql';
import { CaseReleaseService } from '../services/case-release.service';
import { CaseSettleService } from '../services/case-settle.service';
import { StatementNettingService } from '../services/statement-netting.service';

interface Voucher {
  id: string;
  code: string;
  lineId: string | null;
  cancelled?: boolean;
  parts: Record<string, number>;
}
interface Allocation {
  id: string;
  source: string;
  target: string;
  amount: number;
}

export interface SettlementSeed {
  vouchers?: Voucher[];
  /** Hóa đơn cấn vào khoản: source = hóa đơn, target = khoản. */
  invoiced?: Allocation[];
  /** Sao kê cấn hóa đơn: source = dòng tiền, target = hóa đơn. */
  netted?: Allocation[];
  failAt?: 'voucher' | 'link' | 'invoice' | 'net' | 'cancel';
  canNet?: boolean;
  internalLine?: boolean;
}

export const CALLER = {
  userId: 'u1',
  branchId: undefined,
  strictBranchId: undefined,
};

const DEBTS: Record<string, number> = { K: 3_500, B: 10_000 };
const LINES: Record<string, number> = { L1: 3_500, L2: 13_500 };
const INVOICES: Record<string, number> = { I1: 3_500, I2: 10_000 };
const sum = (rows: { amount: number }[]) =>
  rows.reduce((total, r) => total + r.amount, 0);

/**
 * Kho trong bộ nhớ cho hai lệnh `settle`, `release`: các flow con là bản giả ghi vào cùng kho, transaction trả
 * lại khi lỗi. Quy tắc chia tiền, thứ tự bước và chống ghi trùng là code thật; SQL và khóa kiểm ở smoke.
 */
export function settlementSetup(seed: SettlementSeed = {}) {
  let db = {
    vouchers: seed.vouchers ?? [],
    invoiced: seed.invoiced ?? [],
    netted: seed.netted ?? [],
  };
  const log: string[] = [];
  /** Dòng tiền transaction này đã khóa: khóa lại thì không ghi log lần nữa. */
  let locked = new Set<string>();
  let seq = 0;
  const step = (name: SettlementSeed['failAt'], text: string) => {
    log.push(text);
    if (seed.failAt === name) throw new Error(`lỗi ${name}`);
  };
  const live = () => db.vouchers.filter((v) => !v.cancelled);
  const outstanding = (id: string) =>
    DEBTS[id] - live().reduce((t, v) => t + (v.parts[id] ?? 0), 0);

  const query = (sql: string, [a, b]: [never, never]): object[] => {
    const ids = a as unknown as string[];
    const more = b as unknown as string[];
    switch (sql) {
      case SETTLEMENT_DEBT_SQL:
        return DEBTS[a]
          ? [
              {
                id: a,
                caseId: 'c1',
                direction: 'RECEIVABLE',
                partyType: a === 'K' ? 'CUSTOMER' : 'INSURER',
                partyKey: '',
                partyName: a,
                outstanding: outstanding(a),
                active: true,
                licensePlate: null,
              },
            ]
          : [];
      case SETTLEMENT_CASH_SQL:
        return live().flatMap((v) =>
          Object.entries(v.parts)
            .filter(
              ([d]) =>
                ids.includes(d) || (!!v.lineId && more.includes(v.lineId)),
            )
            .map(([debtId, amount]) => ({
              debtId,
              voucherId: v.id,
              lineId: v.lineId,
              date: '2026-07-01',
              amount,
            })),
        );
      case SETTLEMENT_INVOICES_SQL:
        return db.invoiced
          .filter((r) => ids.includes(r.target))
          .map((r) => ({
            allocationId: r.id,
            debtId: r.target,
            invoiceId: r.source,
            date: '2026-07-01',
            amount: r.amount,
          }));
      case SETTLEMENT_NETTINGS_SQL:
        return db.netted
          .filter((r) => ids.includes(r.source) && more.includes(r.target))
          .map((r) => ({
            id: r.id,
            lineId: r.source,
            invoiceId: r.target,
            amount: r.amount,
          }));
      case LOCK_SETTLEMENT_LINES_SQL:
        ids
          .filter((id) => !locked.has(id))
          .forEach((id) => {
            locked.add(id);
            log.push(`khóa dòng ${id}`);
          });
        return query(SETTLEMENT_LINES_SQL, [a, b]);
      case CASE_DEBT_IDS_SQL:
        return Object.keys(DEBTS).map((id) => ({ id }));
      case SETTLEMENT_LINES_SQL:
        return ids.map((id) => ({
          id,
          code: id,
          sourceType: 'BANK',
          left: LINES[id] - sum(db.netted.filter((r) => r.source === id)),
        }));
      case SETTLEMENT_INVOICE_ROOM_SQL:
        return ids.map((id) => ({
          id,
          code: id,
          date: '2026-07-01',
          tax_invoice_status: 1,
          total_amount: INVOICES[id],
          is_deleted: false,
          original_code: null,
          left: INVOICES[id] - sum(db.netted.filter((r) => r.target === id)),
        }));
      case SETTLEMENT_STATEMENTS_SQL:
        return ids
          .filter((id) => LINES[id])
          .map((id) => ({
            id,
            code: id,
            date: '2026-07-01',
            sourceType: 'BANK',
            isInternal: !!seed.internalLine,
            legacyVoucherCode: null,
          }));
      default:
        log.push('khóa dãy số');
        return [];
    }
  };
  const manager = {
    query: (sql: string, params: [never, never]) =>
      Promise.resolve(query(sql, params)),
  };
  const dataSource = {
    transaction: async (work: (m: unknown) => Promise<unknown>) => {
      const before = structuredClone(db);
      locked = new Set();
      try {
        return await work(manager);
      } catch (error) {
        db = before;
        throw error;
      }
    },
  };
  type Emit = (e: object) => void;
  const vouchers = {
    recordVoucherWithin: jest.fn(
      async (
        _m: unknown,
        emit: Emit,
        _b: unknown,
        dto: {
          amount: number;
          caseSplits: { debtLines: { partyType: string }[] }[];
        },
      ) => {
        await Promise.resolve();
        step('voucher', 'ghi phiếu');
        const id = `v${(seq += 1)}`;
        const debt =
          dto.caseSplits[0].debtLines[0].partyType === 'CUSTOMER' ? 'K' : 'B';
        db.vouchers.push({
          id,
          code: `PT-${id}`,
          lineId: null,
          parts: { [debt]: dto.amount },
        });
        emit({ type: 'GARAGE_VOUCHER_CHANGED', documentId: id });
        return { id, voucherCode: `PT-${id}`, amount: dto.amount };
      },
    ),
    changeVoucherStatusWithin: jest.fn(
      async (_m: unknown, _e: Emit, _b: unknown, id: string) => {
        await Promise.resolve();
        step('cancel', 'hủy phiếu');
        const v = db.vouchers.find((x) => x.id === id)!;
        v.cancelled = true;
        return {
          voucherCode: v.code,
          amount: sum(Object.values(v.parts).map((amount) => ({ amount }))),
        };
      },
    ),
  };
  const setLine = (id: string, lineId: string | null) => {
    const v = db.vouchers.find((x) => x.id === id)!;
    v.lineId = lineId;
    return { id, voucherCode: v.code };
  };
  const statements = {
    linkWithin: jest.fn(
      async (_m: unknown, _e: Emit, _b: unknown, id: string, line: string) => {
        await Promise.resolve();
        step('link', 'gắn sao kê');
        return setLine(id, line);
      },
    ),
    unlinkWithin: jest.fn(
      async (_m: unknown, _e: Emit, _b: unknown, id: string) => {
        await Promise.resolve();
        step('link', 'gỡ sao kê');
        return setLine(id, null);
      },
    ),
  };
  const invoices = {
    allocateWithin: jest.fn(
      async (
        context: { dryRun: boolean },
        _c: unknown,
        lines: { invoiceId: string; debtId: string; amount: number }[],
      ) => {
        await Promise.resolve();
        step('invoice', 'cấn hóa đơn');
        // Như lõi thật: chạy thử không ghi phân bổ.
        if (!context.dryRun) {
          db.invoiced.push(
            ...lines.map((l) => ({
              id: `a${(seq += 1)}`,
              source: l.invoiceId,
              target: l.debtId,
              amount: l.amount,
            })),
          );
        }
        return { outcome: {}, linked: new Map() };
      },
    ),
    releaseWithin: jest.fn(async (_x: unknown, _c: unknown, ids: string[]) => {
      await Promise.resolve();
      step('invoice', 'gỡ hóa đơn');
      db.invoiced = db.invoiced.filter((r) => !ids.includes(r.id));
    }),
    afterLinked: jest.fn(() => Promise.resolve()),
  };
  const netoff = {
    applyWithin: jest.fn(
      async (context: { dryRun: boolean }, command: NetoffCommand) => {
        await Promise.resolve();
        step('net', 'cấn sao kê với hóa đơn');
        db.netted = db.netted.filter(
          (r) => !command.reversalIds.includes(r.id),
        );
        if (context.dryRun) return;
        db.netted.push(
          ...command.lines.map((l) => ({
            id: `n${(seq += 1)}`,
            source: l.sourceId,
            target: l.targetId,
            amount: l.amount,
          })),
        );
      },
    ),
  };
  const access = {
    assertSettle: jest.fn(() => Promise.resolve()),
    assertRelease: jest.fn(() => Promise.resolve()),
    canNet: jest.fn(() => Promise.resolve(seed.canNet ?? true)),
    view: jest.fn(() => Promise.resolve({ invoices: true, sources: ['BANK'] })),
  };
  const locks = {
    lockScope: jest.fn(() => Promise.resolve(['c1'])),
    lockDebt: async (_m: unknown, _b: unknown, id: string) => {
      log.push('khóa phiếu DV');
      const [debt] = (await manager.query(SETTLEMENT_DEBT_SQL, [
        id as never,
        undefined as never,
      ])) as unknown[];
      return debt;
    },
  };
  const events = { publish: jest.fn(() => Promise.resolve()) };
  const afterCommit = { publish: jest.fn(() => Promise.resolve()) };
  const netting = new StatementNettingService(
    access as never,
    locks as never,
    netoff as never,
    afterCommit as never,
  );
  const build = <T>(Service: new (...args: never[]) => T): T =>
    new Service(
      ...([
        dataSource,
        events,
        memoryIdempotency(),
        access,
        locks,
        vouchers,
        statements,
        invoices,
        netting,
      ] as never[]),
    );
  let keys = 0;
  return {
    settle: build(CaseSettleService),
    release: build(CaseReleaseService),
    meta: (over: Partial<FlowCommandMeta> = {}): FlowCommandMeta => ({
      actorId: 'u1',
      idempotencyKey: `k${(keys += 1)}`,
      dryRun: false,
      note: null,
      ...over,
    }),
    db: () => db,
    log,
    outstanding,
    netting,
    manager,
    /** Sửa thẳng kho, thay cho thân một lệnh thu chi. */
    edit: (change: (now: typeof db) => void) => change(db),
    mocks: { vouchers, statements, invoices, netoff, access, events },
  };
}
