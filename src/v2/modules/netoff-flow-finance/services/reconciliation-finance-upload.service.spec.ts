import { buildReconSnapshot } from '../helpers/reconciliation-finance-snapshot.helper';
import { ReconciliationFinanceUploadService } from './reconciliation-finance-upload.service';

const source = (id: string, code: string) => ({
  id,
  code,
  date: '2026-01-05',
  description: `CK ${code}`,
  counterparty: 'A',
  money_in: 1000,
  money_out: 0,
  partner_id: null,
  classification: null,
  purpose: null,
  branch_ids: [],
  note: null,
});

const pair = { source_id: 'v1', target_id: 'i1', amount: 400, ids: ['a1'] };

function setup() {
  const built = buildReconSnapshot({
    sources: [source('v1', 'BNK-1'), source('v2', 'BNK-2')],
    pairs: [{ ...pair, note: null }],
    invoices: [
      {
        id: 'i1',
        cash_direction: 'IN',
        code: 'C26T-1',
        partner_name: 'A',
        remaining: 600,
      },
    ],
    partners: [],
    branches: [],
  });
  const rows = built.sheet.map((cells, index) => ({
    rowNumber: index + 2,
    cells: Object.fromEntries(
      Object.entries(cells).filter(([, v]) => v !== null && v !== ''),
    ),
  }));
  rows[0].cells.amount = 700;
  const batches = {
    create: jest.fn((v: object) => v),
    save: jest.fn(async (v: object) => ({ ...v, id: 'up-1' })),
    manager: { tag: 'manager' },
  };
  const data = {
    invoicesByCode: jest.fn(async () => new Map()),
    current: jest.fn(async () => ({
      pairs: new Map([['v1|i1', pair]]),
      current: {
        links: new Map([['v1|i1', 400]]),
        fields: new Map([['v1', built.snapshot.rows[0].fields]]),
      },
    })),
  };
  const flow = {
    apply: jest.fn(async () => ({
      issues: [{ code: 'OVER_TARGET', rowNumber: 1, message: 'Vượt dư' }],
    })),
  };
  const files = { storeOrDiscard: jest.fn() };
  const lifecycle = { discardSiblings: jest.fn() };
  const service = new ReconciliationFinanceUploadService(
    batches as never,
    data as never,
    flow as never,
    files as never,
    lifecycle as never,
  );
  const input = {
    exported: { id: 'ex-1', snapshot: built.snapshot, sourceType: 'BANK' },
    parsed: { batchId: 'ex-1', rows },
    file: { originalname: 'a.xlsx', buffer: Buffer.from('x') },
    visibleIds: new Set(['v1']),
    userId: 'u1',
  };
  return { service, input, batches, flow, files, lifecycle };
}

describe('ReconciliationFinanceUploadService', () => {
  it('lưu lô chờ xác nhận, báo dòng ngoài phạm vi và lỗi cấn trừ', async () => {
    const { service, input, batches, flow, files, lifecycle } = setup();
    const result = await service.preview(input as never);
    expect(flow.apply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ dryRun: true, idempotencyKey: null }),
      { maxLines: 10_000 },
    );
    expect(result.changes).toMatchObject([
      { entityId: 'v1', linkId: 'i1', after: '700.00' },
    ]);
    expect(result.errors).toEqual([
      { rowNumber: 2, message: 'Vượt dư' },
      expect.objectContaining({ rowNumber: 3 }),
    ]);
    expect(batches.save.mock.calls[0][0]).toMatchObject({
      kind: 'UPLOAD',
      status: 'PREVIEWED',
      parentId: 'ex-1',
      changeCount: 1,
      appliedCount: 0,
    });
    expect(files.storeOrDiscard).toHaveBeenCalled();
    // Lô chờ cũ của cùng file xuất thành Đã bỏ.
    expect(lifecycle.discardSiblings).toHaveBeenCalledWith(
      batches.manager,
      expect.objectContaining({ id: 'up-1', parentId: 'ex-1' }),
    );
  });
});
