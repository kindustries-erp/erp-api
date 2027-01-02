import { FlowRejectedException } from '@/v2/core/flows/base';

import type { ReconStoredChange } from '../helpers/reconciliation-finance.types';
import {
  RECONCILIATION_GARAGE_ISSUE,
  RECONCILIATION_STALE_ISSUE,
  ReconciliationFinanceApplyService,
} from './reconciliation-finance-apply.service';
import { ReconciliationFinanceBatchService } from './reconciliation-finance-batch.service';

const change = (over: Partial<ReconStoredChange>): ReconStoredChange => ({
  id: 'link:v1:i1',
  kind: 'LINK_CHANGE',
  entityId: 'v1',
  linkId: 'i1',
  field: null,
  before: '400.00',
  after: '700.00',
  current: '400.00',
  conflict: false,
  rowNumber: 2,
  note: null,
  entityCode: 'BNK-1',
  linkCode: 'C26T-1',
  beforeLabel: null,
  afterLabel: null,
  currentLabel: null,
  ...over,
});

const noteChange = change({
  id: 'field:v1:note',
  kind: 'FIELD',
  linkId: null,
  field: 'note',
  before: null,
  after: 'mới',
  current: null,
});

function setup(options: {
  status: string;
  changes: (ReconStoredChange & { applied?: boolean })[];
  amount: number;
  note: string | null;
  purpose?: string | null;
  garage?: boolean;
}) {
  const manager = {
    findOne: jest.fn(async () => ({
      id: 'b1',
      status: options.status,
      changes: options.changes,
    })),
    update: jest.fn(),
    create: jest.fn((a: unknown, b?: object) => b ?? a),
    save: jest.fn(async (v: object) => ({ ...v, id: 'rev' })),
    getRepository: jest.fn((): unknown => manager),
  };
  const data = {
    garagePairs: jest.fn(async () =>
      options.garage ? new Map([['v1|i1', { caseCode: 'GR-1' }]]) : new Map(),
    ),
    current: jest.fn(async () => ({
      pairs: new Map([['v1|i1', { ids: ['a1'] }]]),
      current: {
        links: new Map([['v1|i1', options.amount]]),
        fields: new Map<string, Record<string, string | null>>([
          ['v1', { note: options.note }],
          ['i1', { invoicePurpose: options.purpose ?? null }],
        ]),
      },
    })),
  };
  const flow = { applyWithin: jest.fn() };
  const dataSource = {
    transaction: (work: (m: unknown) => unknown) =>
      Promise.resolve(work(manager)),
  };
  const vouchers = { updateWithin: jest.fn() };
  const invoices = { updateLabelsWithin: jest.fn() };
  const bus = { publish: jest.fn() };
  const service = new ReconciliationFinanceApplyService(
    dataSource as never,
    { publish: jest.fn() } as never,
    {} as never,
    data as never,
    flow as never,
    vouchers as never,
    bus as never,
    new ReconciliationFinanceBatchService(),
    invoices as never,
  );
  return { service, manager, flow, vouchers, bus, invoices };
}

const caller = { userId: 'u1', branchId: undefined };

describe('ReconciliationFinanceApplyService', () => {
  it('đảo phân bổ cũ, ghi số mới và sửa nhãn', async () => {
    const { service, manager, flow, vouchers, bus } = setup({
      status: 'PREVIEWED',
      changes: [change({}), noteChange],
      amount: 400,
      note: null,
    });
    await service.apply('b1', ['link:v1:i1', 'field:v1:note'], caller);
    expect(flow.applyWithin.mock.calls[0][1]).toMatchObject({
      reversalIds: ['a1'],
      lines: [{ sourceId: 'v1', targetId: 'i1', amount: 700 }],
    });
    expect(flow.applyWithin.mock.calls[0][3]).toMatchObject({
      maxLines: 10_000,
    });
    expect(vouchers.updateWithin).toHaveBeenCalledWith(
      expect.anything(),
      'v1',
      { note: 'mới' },
      undefined,
    );
    // Lô đã áp, cột đếm cập nhật; lô chờ khác cùng file xuất thành Đã bỏ.
    expect(manager.update).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        status: 'APPLIED',
        changeCount: 2,
        appliedCount: 2,
      }),
    );
    expect(bus.publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids: ['v1'],
        actorId: 'u1',
      },
    ]);
  });

  describe('mục đích hóa đơn', () => {
    const purpose = change({
      id: 'field:i1:invoicePurpose',
      kind: 'FIELD',
      entityId: 'i1',
      linkId: null,
      field: 'invoicePurpose',
      before: null,
      after: 'c1',
      current: null,
    });
    const base = { status: 'PREVIEWED', amount: 400, note: null };

    it('ghi lên hóa đơn và báo hạch toán dựng lại bút toán của hóa đơn', async () => {
      const { service, invoices, vouchers, bus } = setup({
        ...base,
        changes: [purpose],
      });
      await service.apply('b1', [purpose.id], caller);
      expect(invoices.updateLabelsWithin).toHaveBeenCalledWith(
        expect.anything(),
        'i1',
        { categoryId: 'c1' },
      );
      expect(vouchers.updateWithin).not.toHaveBeenCalled();
      expect(bus.publish).toHaveBeenCalledWith([
        expect.objectContaining({ scope: 'CASHFLOW', ids: [] }),
        expect.objectContaining({ scope: 'INVOICE', ids: ['i1'] }),
      ]);
    });

    it('người khác vừa đổi thì chặn, chỉ đúng hóa đơn', async () => {
      const { service, invoices } = setup({
        ...base,
        changes: [purpose],
        purpose: 'c2',
      });
      await expect(
        service.apply('b1', [purpose.id], caller),
      ).rejects.toMatchObject({
        issues: [
          expect.objectContaining({
            code: RECONCILIATION_STALE_ISSUE,
            ref: expect.objectContaining({ type: 'INVOICE', id: 'i1' }),
          }),
        ],
      });
      expect(invoices.updateLabelsWithin).not.toHaveBeenCalled();
    });

    it('hoàn tác trả lại mục đích cũ', async () => {
      const { service, invoices } = setup({
        ...base,
        status: 'APPLIED',
        changes: [{ ...purpose, current: 'c0', applied: true }],
        purpose: 'c1',
      });
      await service.revert('b1', false, caller);
      expect(invoices.updateLabelsWithin).toHaveBeenCalledWith(
        expect.anything(),
        'i1',
        { categoryId: 'c0' },
      );
    });
  });

  it('số đã đổi sau khi xem trước: chặn bằng issues RECONCILIATION_STALE, không ghi', async () => {
    const { service, flow, vouchers, bus } = setup({
      status: 'PREVIEWED',
      changes: [change({})],
      amount: 500,
      note: null,
    });
    const rejected = service.apply('b1', ['link:v1:i1'], caller);
    await expect(rejected).rejects.toBeInstanceOf(FlowRejectedException);
    await expect(rejected).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: RECONCILIATION_STALE_ISSUE,
          rowNumber: 2,
          ref: expect.objectContaining({ id: 'v1', code: 'BNK-1' }),
        }),
      ],
    });
    expect(bus.publish).not.toHaveBeenCalled();
    expect(flow.applyWithin).not.toHaveBeenCalled();
    expect(vouchers.updateWithin).not.toHaveBeenCalled();
  });

  it('hoàn tác bỏ qua mục đã bị sửa sau lô, trả lại mục còn nguyên', async () => {
    const { service, flow, vouchers } = setup({
      status: 'APPLIED',
      changes: [
        { ...change({}), applied: true },
        { ...noteChange, applied: true },
      ],
      amount: 700,
      note: 'người khác sửa',
    });
    const { data: result } = await service.revert('b1', false, caller);
    expect(result.skipped.map((c) => c.id)).toEqual(['field:v1:note']);
    expect(flow.applyWithin.mock.calls[0][1]).toMatchObject({
      lines: [{ amount: 400 }],
    });
    expect(vouchers.updateWithin).not.toHaveBeenCalled();
  });

  it('xem trước hoàn tác chỉ trả danh sách, không ghi và không báo hạch toán', async () => {
    const { service, manager, flow, bus } = setup({
      status: 'APPLIED',
      changes: [{ ...change({}), applied: true }],
      amount: 700,
      note: null,
    });
    const { data: result } = await service.revert('b1', true, caller);
    expect(result.revertable.map((c) => c.id)).toEqual(['link:v1:i1']);
    expect(manager.save).not.toHaveBeenCalled();
    expect(flow.applyWithin).not.toHaveBeenCalled();
    expect(bus.publish).toHaveBeenCalledWith([
      expect.objectContaining({ ids: [] }),
    ]);
  });

  it('cặp của phiếu garage: không áp, và hoàn tác thì bỏ qua', async () => {
    const applying = setup({
      status: 'PREVIEWED',
      changes: [change({}), noteChange],
      amount: 400,
      note: null,
      garage: true,
    });
    await expect(
      applying.service.apply('b1', ['link:v1:i1'], caller),
    ).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: RECONCILIATION_GARAGE_ISSUE,
          message: expect.stringContaining('GR-1'),
        }),
      ],
    });
    expect(applying.flow.applyWithin).not.toHaveBeenCalled();
    await applying.service.apply('b1', ['field:v1:note'], caller);
    expect(applying.vouchers.updateWithin).toHaveBeenCalled();

    const undoing = setup({
      status: 'APPLIED',
      changes: [{ ...change({}), applied: true }],
      amount: 700,
      note: null,
      garage: true,
    });
    const { data } = await undoing.service.revert('b1', true, caller);
    expect(data).toMatchObject({
      revertable: [],
      skipped: [{ id: 'link:v1:i1' }],
    });
  });
});
