import { BadRequestException } from '@nestjs/common';

import type { FinanceWebDraftRow } from '../helpers/reconciliation-finance-web.types';
import { webData } from '../testing/reconciliation-finance-web.fixtures';
import { ReconciliationFinanceWebPreviewService } from './reconciliation-finance-web-preview.service';

const LINKS: FinanceWebDraftRow[] = [
  {
    id: 'link:s1:i1',
    kind: 'LINK',
    sourceId: 's1',
    invoiceId: 'i1',
    amount: 3e6,
  },
  {
    id: 'link:s1:i2',
    kind: 'LINK',
    sourceId: 's1',
    invoiceId: 'i2',
    amount: 2e6,
  },
];

function setup(draft: FinanceWebDraftRow[]) {
  const batches = {
    create: (v: object) => v,
    save: jest.fn((v: object) => Promise.resolve({ ...v, id: 'up' })),
    manager: {},
  };
  const data = {
    current: jest.fn(() =>
      Promise.resolve({
        pairs: new Map(),
        current: {
          links: new Map(),
          fields: new Map<string, Record<string, string | null>>([
            ['s1', { note: null, purpose: null }],
            ['i1', { invoicePurpose: null, invoiceNote: null }],
          ]),
        },
      }),
    ),
    garagePairs: jest.fn(() => Promise.resolve(new Map())),
  };
  const flow = {
    apply: jest.fn(() => Promise.resolve({ issues: [] as object[] })),
  };
  const lifecycle = { discardSiblings: jest.fn() };
  const service = new ReconciliationFinanceWebPreviewService(
    batches as never,
    data as never,
    flow as never,
    lifecycle as never,
    {
      list: () =>
        Promise.resolve([
          {
            id: 'c1',
            name: 'Dịch vụ',
            isActive: true,
            accounts: [{ direction: 'OUT' }],
          },
        ]),
    } as never,
  );
  const session = {
    id: 'b1',
    sourceType: 'BANK',
    branchId: null,
    dateFrom: '2026-08-01',
    dateTo: '2026-08-31',
    actorId: 'u1',
    draft,
    snapshot: { web: webData() },
  };
  const run = (seen = ['s1']) =>
    service.preview(session as never, () => Promise.resolve(new Set(seen)));
  return { run, batches, data, flow, lifecycle };
}

describe('ReconciliationFinanceWebPreviewService', () => {
  it('tạo lô chờ kênh WEB, chạy thử qua lõi cấn trừ, không ghi', async () => {
    const { run, batches, flow, lifecycle } = setup(LINKS);
    const result = await run();
    expect(result.errors).toEqual([]);
    expect(result.changes.map((c) => [c.id, c.entityCode, c.after])).toEqual([
      ['link:s1:i1', 'SK-1', '3000000.00'],
      ['link:s1:i2', 'SK-1', '2000000.00'],
    ]);
    expect(flow.apply).toHaveBeenCalledWith(
      expect.objectContaining({ reversalIds: [] }),
      expect.objectContaining({ dryRun: true }),
      expect.anything(),
    );
    expect(batches.save.mock.calls[0][0]).toMatchObject({
      kind: 'UPLOAD',
      channel: 'WEB',
      status: 'PREVIEWED',
      parentId: 'b1',
    });
    expect(lifecycle.discardSiblings).toHaveBeenCalled();
  });

  it('lỗi vượt số còn lại của lõi chỉ đúng mục nháp', async () => {
    const { run, flow } = setup(LINKS);
    flow.apply.mockResolvedValue({
      issues: [{ rowNumber: 2, message: 'Vượt số còn lại' }],
    });
    const { errors, draftKeys } = await run();
    expect(draftKeys[errors[0].rowNumber]).toBe('link:s1:i2');
  });

  it('dòng tiền không còn và cặp vừa thuộc phiếu garage thành lỗi', async () => {
    const hidden = await setup(LINKS).run([]);
    expect(hidden.changes).toEqual([]);
    expect(hidden.errors[0].message).toContain('không còn');
    const locked = setup(LINKS);
    locked.data.garagePairs.mockResolvedValue(
      new Map([['s1|i1', { caseCode: 'GR-9' }]]) as never,
    );
    const { errors, changes } = await locked.run();
    expect(errors[0].message).toContain('GR-9');
    expect(changes.map((c) => c.linkId)).toEqual(['i2']);
  });

  it('mục đích hóa đơn: không hỏi quyền xem dòng tiền, hiện tên; hóa đơn đã xóa thành lỗi', async () => {
    const purpose = (invoiceId: string): FinanceWebDraftRow => ({
      id: `field:${invoiceId}:invoicePurpose`,
      kind: 'INVOICE',
      invoiceId,
      field: 'invoicePurpose',
      value: 'c1',
    });
    const { changes, errors, draftKeys } = await setup([
      purpose('i1'),
      purpose('i2'),
    ]).run([]);
    expect(changes).toEqual([
      expect.objectContaining({
        id: 'field:i1:invoicePurpose',
        entityCode: 'C26-1201 · KHÁCH VÍ DỤ MỘT',
        afterLabel: 'Dịch vụ',
      }),
    ]);
    expect(errors).toHaveLength(1);
    expect(draftKeys[errors[0].rowNumber]).toBe('field:i2:invoicePurpose');
  });

  it('chỉ có ghi chú riêng thì báo chưa điền', async () => {
    const memo: FinanceWebDraftRow = { id: 'm', kind: 'MEMO', text: 'x' };
    await expect(setup([memo]).run()).rejects.toThrow(BadRequestException);
  });
});
