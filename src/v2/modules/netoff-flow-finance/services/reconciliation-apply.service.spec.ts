import { ConflictException } from '@nestjs/common';

import type { ReconStoredChange } from '../helpers/reconciliation.types';
import { ReconciliationApplyService } from './reconciliation-apply.service';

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
}) {
  const manager = {
    findOne: jest.fn(async () => ({
      id: 'b1',
      status: options.status,
      changes: options.changes,
    })),
    update: jest.fn(),
    create: jest.fn((_: unknown, v: object) => v),
    save: jest.fn(async (v: object) => ({ ...v, id: 'rev' })),
  };
  const data = {
    current: jest.fn(async () => ({
      pairs: new Map([['v1|i1', { ids: ['a1'] }]]),
      current: {
        links: new Map([['v1|i1', options.amount]]),
        fields: new Map([['v1', { note: options.note }]]),
      },
    })),
  };
  const flow = { applyWithin: jest.fn() };
  const dataSource = {
    transaction: (work: (m: unknown) => unknown) =>
      Promise.resolve(work(manager)),
  };
  const vouchers = { updateWithin: jest.fn() };
  const bus = { publish: jest.fn() };
  const service = new ReconciliationApplyService(
    dataSource as never,
    { publish: jest.fn() } as never,
    {} as never,
    data as never,
    flow as never,
    vouchers as never,
    bus as never,
  );
  return { service, manager, flow, vouchers, bus };
}

const caller = { userId: 'u1', branchId: undefined };

describe('ReconciliationApplyService', () => {
  it('đảo phân bổ cũ, ghi số mới và sửa nhãn', async () => {
    const { service, flow, vouchers, bus } = setup({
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
    expect(bus.publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids: ['v1'],
        actorId: 'u1',
      },
    ]);
  });

  it('số đã đổi sau khi xem trước thì 409, không ghi', async () => {
    const { service, flow, vouchers, bus } = setup({
      status: 'PREVIEWED',
      changes: [change({})],
      amount: 500,
      note: null,
    });
    await expect(service.apply('b1', ['link:v1:i1'], caller)).rejects.toThrow(
      ConflictException,
    );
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
    const result = await service.revert('b1', false, caller);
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
    const result = await service.revert('b1', true, caller);
    expect(result.revertable.map((c) => c.id)).toEqual(['link:v1:i1']);
    expect(manager.save).not.toHaveBeenCalled();
    expect(flow.applyWithin).not.toHaveBeenCalled();
    expect(bus.publish).toHaveBeenCalledWith([
      expect.objectContaining({ ids: [] }),
    ]);
  });
});
