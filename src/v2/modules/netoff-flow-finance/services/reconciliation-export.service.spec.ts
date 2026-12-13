import { BadRequestException } from '@nestjs/common';

import { RECON_MAX_ROWS } from '../helpers/reconciliation-columns';
import { ReconciliationExportService } from './reconciliation-export.service';

const source = {
  id: 'v1',
  code: 'BNK-1',
  date: '2026-01-05',
  description: 'CK',
  counterparty: 'A',
  money_in: 1000,
  money_out: 0,
  partner_id: null,
  classification: null,
  purpose: null,
  branch_ids: [],
  note: null,
};

const scope = {
  sourceType: 'BANK' as const,
  accountId: null,
  dateFrom: '2026-01-01',
  dateTo: '2026-01-31',
  branchId: null,
};

function setup(sources: object[]) {
  const batches = {
    create: jest.fn((v: object) => v),
    save: jest.fn(async (v: object) => ({ ...v, id: 'batch-1' })),
  };
  const data = {
    exportSources: jest.fn(async () => sources),
    pairs: jest.fn(async () => []),
    invoices: jest.fn(async () => []),
    partners: jest.fn(async () => []),
    branches: jest.fn(async () => []),
  };
  const flow = { refresh: jest.fn() };
  const files = { store: jest.fn() };
  const service = new ReconciliationExportService(
    batches as never,
    data as never,
    flow as never,
    files as never,
  );
  return { service, batches, flow, files };
}

describe('ReconciliationExportService', () => {
  it('đồng bộ V1 trước, lưu lô EXPORT và file', async () => {
    const { service, batches, flow, files } = setup([source]);
    const result = await service.export(scope, 'u1');
    expect(flow.refresh).toHaveBeenCalledWith(['v1']);
    expect(batches.save.mock.calls[0][0]).toMatchObject({
      kind: 'EXPORT',
      status: 'EXPORTED',
      actorId: 'u1',
    });
    expect(result.batchId).toBe('batch-1');
    expect(result.fileName).toBe('doi-chieu-bank-2026-01-01_2026-01-31.xlsx');
    expect(files.store).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'batch-1' }),
      result.fileName,
      result.buffer,
      'u1',
    );
  });

  it('phạm vi rỗng hoặc quá lớn thì từ chối, không lưu lô', async () => {
    const empty = setup([]);
    await expect(empty.service.export(scope, null)).rejects.toThrow(
      BadRequestException,
    );
    const many = setup(
      Array.from({ length: RECON_MAX_ROWS + 1 }, (_, i) => ({
        ...source,
        id: `v${i}`,
      })),
    );
    await expect(many.service.export(scope, null)).rejects.toThrow('Vượt');
    expect(many.batches.save).not.toHaveBeenCalled();
  });
});
