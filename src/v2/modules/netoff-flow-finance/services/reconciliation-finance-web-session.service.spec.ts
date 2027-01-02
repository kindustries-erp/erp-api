import { ConflictException, ForbiddenException } from '@nestjs/common';

import type { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import type { FinanceWebDraftRow } from '../helpers/reconciliation-finance-web.types';
import { webData } from '../testing/reconciliation-finance-web.fixtures';
import { ReconciliationFinanceWebSessionService } from './reconciliation-finance-web-session.service';

const SCOPE = {
  sourceType: 'BANK' as const,
  dateFrom: '2026-08-01',
  dateTo: '2026-08-31',
  branchId: null,
};
const LINK: FinanceWebDraftRow = {
  id: 'link:s1:i1',
  kind: 'LINK',
  sourceId: 's1',
  invoiceId: 'i1',
  amount: 3e6,
};

function setup() {
  let row: ReconciliationBatchFinance | null = null;
  const qb: Record<string, jest.Mock> = {};
  for (const m of ['where', 'andWhere', 'orderBy']) qb[m] = jest.fn(() => qb);
  qb.getOne = jest.fn(() => Promise.resolve(row && { ...row }));
  const batches = {
    createQueryBuilder: () => qb,
    query: jest.fn(),
    create: (v: object) => v,
    save: jest.fn((v: ReconciliationBatchFinance) => {
      row = { ...v, id: 'b1' };
      return Promise.resolve({ ...row });
    }),
    findOne: jest.fn(() => Promise.resolve(row && { ...row })),
    update: jest.fn((where: { draftVersion: number }, patch: object) => {
      const hit = row?.draftVersion === where.draftVersion;
      if (hit) Object.assign(row!, patch);
      return Promise.resolve({ affected: hit ? 1 : 0 });
    }),
    manager: {
      transaction: (fn: (m: unknown) => unknown) =>
        fn({ query: jest.fn(), getRepository: () => batches }),
    },
  };
  const data = { collect: jest.fn(() => Promise.resolve(webData())) };
  const previewer = { preview: jest.fn() };
  const service = new ReconciliationFinanceWebSessionService(
    batches as never,
    data as never,
    previewer as never,
  );
  return { service, data, batches, previewer };
}

describe('ReconciliationFinanceWebSessionService', () => {
  it('mở phiên: lưu lô WEB theo nguồn, kỳ, chi nhánh; có mục đích không cần hóa đơn', async () => {
    const { service, batches } = setup();
    const view = await service.open(SCOPE, 'u1');
    expect(batches.save.mock.calls[0][0]).toMatchObject({
      ...SCOPE,
      kind: 'EXPORT',
      channel: 'WEB',
      actorId: 'u1',
    });
    expect(view).toMatchObject({ id: 'b1', version: 0, draft: [] });
    expect(view.purposes.filter((p) => p.noInvoice).map((p) => p.id)).toEqual(
      expect.arrayContaining(['LOAN', 'SALARY', 'INTERNAL_TRANSFER']),
    );
  });

  it('mở lại: còn nháp thì giữ số liệu cũ, hết nháp thì lấy mới', async () => {
    const { service, data } = setup();
    const view = await service.open(SCOPE, 'u1');
    await service.saveDraft(view.id, { version: 0, rows: [LINK] }, 'u1');
    expect((await service.open(SCOPE, 'u1')).draft).toHaveLength(1);
    expect(data.collect).toHaveBeenCalledTimes(1);
    await service.saveDraft(view.id, { version: 1, rows: [] }, 'u1');
    await service.open(SCOPE, 'u1');
    expect(data.collect).toHaveBeenCalledTimes(2);
  });

  it('phiên lưu trước khi hóa đơn có mục đích: đọc lại số liệu, giữ nháp', async () => {
    const { service, data } = setup();
    const old = webData();
    old.invoices = old.invoices.map(
      ({ note: _n, purposeId: _p, ...i }) => i,
    ) as never;
    data.collect.mockResolvedValueOnce(old);
    const { id } = await service.open(SCOPE, 'u1');
    await service.saveDraft(id, { version: 0, rows: [LINK] }, 'u1');
    const view = await service.get(id, 'u1');
    expect(view.invoices[0].note).toBeNull();
    expect(view.draft).toHaveLength(1);
  });

  it('hai tab: bản cũ không đè bản mới; người khác không mở được', async () => {
    const { service } = setup();
    const { id } = await service.open(SCOPE, 'u1');
    await service.saveDraft(id, { version: 0, rows: [LINK] }, 'u1');
    await expect(
      service.saveDraft(id, { version: 0, rows: [] }, 'u1'),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.preview(id, 0, 'u1', () => Promise.resolve(new Set())),
    ).rejects.toThrow(ConflictException);
    await expect(service.get(id, 'u2')).rejects.toThrow(ForbiddenException);
  });

  it('danh sách đang dở không tính phiên chỉ có ghi chú riêng', async () => {
    const { service, batches } = setup();
    const savedAt = new Date('2026-08-31T00:00:00Z');
    batches.query.mockResolvedValue([
      { id: 'a', draft: [LINK], savedAt },
      { id: 'b', draft: [{ id: 'm', kind: 'MEMO', text: 'x' }], savedAt },
    ]);
    const list = await service.list('u1', null, ['BANK']);
    expect(list).toEqual([
      { id: 'a', filled: 1, savedAt: savedAt.toISOString() },
    ]);
  });
});
