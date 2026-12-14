import { buildReconSnapshot } from '../helpers/reconciliation-snapshot.helper';
import { ReconciliationUploadService } from './reconciliation-upload.service';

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
    refresh: jest.fn(),
    preview: jest.fn(async () => ({
      errors: [{ sourceId: 'v1', targetId: 'i1', message: 'Vượt dư' }],
    })),
  };
  const files = { store: jest.fn() };
  const service = new ReconciliationUploadService(
    batches as never,
    data as never,
    flow as never,
    files as never,
  );
  const input = {
    exported: { id: 'ex-1', snapshot: built.snapshot, sourceType: 'BANK' },
    parsed: { batchId: 'ex-1', rows },
    file: { originalname: 'a.xlsx', buffer: Buffer.from('x') },
    visibleIds: new Set(['v1']),
    userId: 'u1',
  };
  return { service, input, batches, flow, files };
}

describe('ReconciliationUploadService', () => {
  it('lưu lô chờ xác nhận, báo dòng ngoài phạm vi và lỗi cấn trừ', async () => {
    const { service, input, batches, flow, files } = setup();
    const result = await service.preview(input as never);
    expect(flow.refresh).toHaveBeenCalledWith(['v1']);
    expect(flow.preview).toHaveBeenCalledWith(expect.anything(), {
      maxLines: 10_000,
    });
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
    });
    expect(files.store).toHaveBeenCalled();
  });
});
