import type { FlowContext, FlowIssue } from '@/v2/core/flows/base';
import type { NetoffFlowEvent } from '@/v2/core/flows/netoff';
import type { StatementNettingScope } from '@/v2/modules/cashflow-garage/ports/statement-netting.port';

import {
  type SettlementSeed,
  settlementSetup,
} from '../testing/case-settlement.testing';

/** Khoản K đã thu đủ, có hóa đơn; `netted` tùy từng test. */
const paid = (over: SettlementSeed = {}): SettlementSeed => ({
  vouchers: [{ id: 'v0', code: 'PT-0', lineId: 'L1', parts: { K: 3_500 } }],
  invoiced: [{ id: 'a0', source: 'I1', target: 'K', amount: 3_500 }],
  ...over,
});
const NETTED = [{ id: 'n0', source: 'L1', target: 'I1', amount: 3_500 }];

function setup(seed: SettlementSeed) {
  const t = settlementSetup(seed);
  const run = async (
    change: Parameters<typeof t.edit>[0],
    over: {
      actorId?: string | null;
      dryRun?: boolean;
      issues?: FlowIssue[];
      scope?: StatementNettingScope;
    } = {},
  ) => {
    const context = {
      manager: t.manager,
      emit: jest.fn(),
      issues: over.issues ?? [],
      dryRun: over.dryRun ?? false,
    } as unknown as FlowContext<NetoffFlowEvent>;
    const meta = t.meta({
      actorId: over.actorId === undefined ? 'u1' : over.actorId,
      idempotencyKey: null,
    });
    const result = await t.netting.around(
      context,
      meta,
      { voucherIds: ['v0'], ...over.scope },
      () => {
        t.edit(change);
        return Promise.resolve('xong');
      },
    );
    return { result, codes: context.issues.map((i) => i.code), context };
  };
  return { t, run };
}

describe('StatementNettingService.around', () => {
  it('hủy phiếu: gỡ phần cấn, báo mã chứng từ và số tiền', async () => {
    const { t, run } = setup(paid({ netted: NETTED }));
    const { result, context } = await run((db) => {
      db.vouchers[0].cancelled = true;
    });
    expect(result).toBe('xong');
    expect(t.db().netted).toEqual([]);
    expect(context.issues).toMatchObject([
      { code: 'NETTING_RELEASED', severity: 'warning' },
    ]);
    expect(context.issues[0].message).toContain(
      'sao kê L1 với hóa đơn I1: 3.500 đ',
    );
  });

  it('gắn sao kê: cấn với hóa đơn đang có của khoản, khóa ghi sổ luôn có giá trị', async () => {
    const { t, run } = setup(
      paid({
        vouchers: [
          { id: 'v0', code: 'PT-0', lineId: null, parts: { K: 3_500 } },
        ],
      }),
    );
    const { codes } = await run((db) => {
      db.vouchers[0].lineId = 'L1';
    });
    expect(codes).toEqual(['NETTING_ADDED']);
    expect(t.db().netted).toMatchObject([{ source: 'L1', target: 'I1' }]);
    const meta = (t.mocks.netoff.applyWithin.mock.calls as unknown[][])[0][2];
    expect(meta).toMatchObject({
      idempotencyKey: expect.stringMatching(/^statement-netting:.+/) as string,
    });
  });

  it('lệnh không đổi tiền, sao kê, hóa đơn: không tự cấn phần còn thiếu từ trước', async () => {
    const { t, run } = setup(paid());
    expect((await run(() => undefined)).codes).toEqual([]);
    expect(t.mocks.netoff.applyWithin).not.toHaveBeenCalled();
  });

  it('thiếu quyền: vẫn gỡ phần thừa, bỏ phần cấn thêm và cảnh báo; lệnh nội bộ thì cấn đủ', async () => {
    const seed = () => paid({ netted: NETTED, canNet: false });
    const move = (db: { vouchers: { lineId: string | null }[] }) => {
      db.vouchers[0].lineId = 'L2';
    };
    const user = setup(seed());
    expect((await user.run(move)).codes).toEqual([
      'NETTING_RELEASED',
      'NETTING_SKIPPED',
    ]);
    expect(user.t.db().netted).toEqual([]);
    const script = setup(seed());
    expect((await script.run(move, { actorId: null })).codes).toEqual([
      'NETTING_RELEASED',
      'NETTING_ADDED',
    ]);
    expect(script.t.db().netted).toMatchObject([{ source: 'L2' }]);
  });

  it('không xem được sao kê, hóa đơn: chỉ báo số tiền, không lộ mã', async () => {
    const { t, run } = setup(paid({ netted: NETTED }));
    t.mocks.access.view.mockResolvedValue({ invoices: false, sources: [] });
    const { context } = await run((db) => {
      db.vouchers[0].cancelled = true;
    });
    expect(context.issues[0].message).toContain('3.500 đ');
    expect(context.issues[0].message).not.toMatch(/L1|I1/);
  });

  it('thân lệnh đã báo lỗi thì không đụng sổ cấn trừ', async () => {
    const { t, run } = setup(paid({ netted: NETTED }));
    await run(
      (db) => {
        db.vouchers[0].cancelled = true;
      },
      {
        issues: [{ code: 'X', severity: 'error', message: '' } as FlowIssue],
      },
    );
    expect(t.mocks.netoff.applyWithin).not.toHaveBeenCalled();
  });

  it('chạy thử cấn hóa đơn: tính theo hóa đơn sắp cấn', async () => {
    const { run } = setup(paid({ invoiced: [] }));
    const { codes } = await run(() => undefined, {
      dryRun: true,
      scope: {
        plannedInvoices: [{ debtId: 'K', invoiceId: 'I1', amount: 3_500 }],
      },
    });
    expect(codes).toEqual(['NETTING_ADDED']);
  });
});
