import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import type { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';
import type { ReconciliationGarageChange } from '../helpers/reconciliation-garage-changes.helper';
import type { WebDraftRow } from '../helpers/reconciliation-garage-web-draft.rules';
import { buildWorkSnapshot } from '../helpers/reconciliation-garage-work-cases.helper';
import { WORK_FIRST_ROW } from '../helpers/reconciliation-garage-work-columns';
import { readWorkRows } from '../helpers/reconciliation-garage-work-changes.helper';
import { readWorkSheet } from '../helpers/reconciliation-garage-work-parse.helper';
import { buildWorkRows } from '../helpers/reconciliation-garage-work-rows.helper';
import { addReconciliationGarageWorkSheets } from '../helpers/reconciliation-garage-work-sheets.helper';
import { workFixture } from '../testing/reconciliation-garage-work.fixtures';
import { ReconciliationGarageWebService } from './reconciliation-garage-web.service';

const PERIOD = { dateFrom: '2026-12-01', dateTo: '2026-12-31', caseIds: null };
const FULL = { invoices: true, bank: true, cash: true };

function setup() {
  const store: ReconciliationBatchGarage[] = [];
  let found: ReconciliationBatchGarage | null = null;
  const qb: Record<string, jest.Mock> = {};
  for (const m of ['where', 'andWhere', 'setParameter', 'orderBy']) {
    qb[m] = jest.fn(() => qb);
  }
  qb.getOne = jest.fn(() => Promise.resolve(found && { ...found }));
  const batches = {
    createQueryBuilder: () => qb,
    query: jest.fn((): Promise<object[]> => Promise.resolve([])),
    create: (v: object) => v,
    save: jest.fn((v: ReconciliationBatchGarage) => {
      const row = { ...v, id: `s${store.length + 1}` };
      store.push(row);
      found = row;
      return Promise.resolve(row);
    }),
    findOne: jest.fn(({ where }: { where: { id: string } }) => {
      const row = store.find((s) => s.id === where.id);
      return Promise.resolve(row ? { ...row } : null);
    }),
    update: jest.fn(
      (where: { id: string; draftVersion: number }, patch: object) => {
        const row = store.find(
          (s) => s.id === where.id && s.draftVersion === where.draftVersion,
        );
        if (row) Object.assign(row, patch);
        return Promise.resolve({ affected: row ? 1 : 0 });
      },
    ),
    manager: {
      transaction: (fn: (m: unknown) => unknown) =>
        fn({ query: jest.fn(), getRepository: () => batches }),
    },
  };
  const { cases, sources } = workFixture();
  const access = { ...FULL };
  const exporter = {
    collect: jest.fn(() => {
      const rows = buildWorkRows(cases, sources);
      return Promise.resolve({
        cases,
        work: {
          cases,
          rows,
          sources,
          access: { ...access },
          documents: { from: '2025-10-01', to: '2026-12-31' },
        },
        snapshot: {
          cases: Object.fromEntries(cases.map((c) => [c.id, c.code])),
          rows: [],
          work: buildWorkSnapshot(cases, rows, sources.debts, { ...access }),
        },
      });
    }),
  };
  const previewer = { preview: jest.fn().mockResolvedValue({ batchId: 'b' }) };
  const rights = { access: jest.fn(() => Promise.resolve({ ...access })) };
  const service = new ReconciliationGarageWebService(
    batches as never,
    exporter as never,
    previewer as never,
    rights as never,
  );
  return {
    service,
    store,
    batches,
    exporter,
    previewer,
    access,
    cases,
    sources,
  };
}

type View = Awaited<ReturnType<ReconciliationGarageWebService['open']>>;
const draftAt = (
  view: View,
  index: number,
  cells: WebDraftRow['cells'],
): WebDraftRow => {
  const line = view.sheets[0].rows[index];
  return {
    id: view.rowIds[index],
    caseCode: String(line.caseCode),
    category: String(line.category),
    party: String(line.party),
    cells,
  };
};
const rowOf = (view: View, party: string) =>
  view.sheets[0].rows.findIndex((r) => r.party === party);
const NEW = {
  newDate: '2026-12-20',
  newAmount: 300_000,
  newMethod: 'Tiền mặt',
};

describe('ReconciliationGarageWebService', () => {
  it('mở phiên: đủ sáu sheet, mỗi hàng có khóa riêng, ngày dạng chữ', async () => {
    const { service, store } = setup();
    const view = await service.open(PERIOD, 'u1');
    expect(view.sheets.map((s) => s.label)).toEqual([
      'Đối soát',
      'Thông tin phiếu',
      'Thu chi',
      'HĐ đầu ra',
      'HĐ đầu vào',
      'Sao kê',
    ]);
    expect(new Set(view.rowIds).size).toBe(view.sheets[0].rows.length);
    expect(view.sheets[2].rows[0].date).toBe('2026-12-06');
    expect(store[0]).toMatchObject({
      kind: 'EXPORT',
      channel: 'WEB',
      actorId: 'u1',
      draftVersion: 0,
    });
  });

  it('số trên web bằng số trong file Excel cùng dữ liệu', async () => {
    const { service, cases, sources } = setup();
    const view = await service.open(PERIOD, 'u1');
    const wb = new ExcelJS.Workbook();
    addReconciliationGarageWorkSheets(wb, {
      cases,
      rows: buildWorkRows(cases, sources),
      sources,
      access: FULL,
    });
    for (const sheet of view.sheets) {
      const ws = wb.getWorksheet(sheet.label)!;
      sheet.rows.forEach((line, i) => {
        const columns = sheet.columns.filter((c) => c.key !== 'memo');
        columns.forEach((column, c) => {
          const { value, model } = ws.getCell(WORK_FIRST_ROW + i, c + 1);
          const raw = model.formula ? model.result : value;
          const shown =
            raw instanceof Date ? raw.toISOString().slice(0, 10) : raw;
          const at = `${sheet.label}.${column.key}#${i}`;
          expect([at, shown || null]).toEqual([at, line[column.key] || null]);
        });
      });
    }
  });

  it('mở lại: còn nháp thì giữ phiên và số liệu cũ, chưa điền thì lấy số liệu mới', async () => {
    const { service, store, exporter } = setup();
    const first = await service.open(PERIOD, 'u1');
    await service.open(PERIOD, 'u1');
    expect(exporter.collect).toHaveBeenCalledTimes(2);
    await service.saveDraft(
      first.id,
      { version: 1, rows: [draftAt(first, 0, { note: 'x' })] },
      'u1',
    );
    const again = await service.open(PERIOD, 'u1');
    expect(exporter.collect).toHaveBeenCalledTimes(2);
    expect(again.draft).toHaveLength(1);
    expect(store).toHaveLength(1);
  });

  it('phiên cũ còn chứng từ theo kỳ: mở lại thì lấy số liệu cả năm, giữ ô đã điền', async () => {
    const { service, store, exporter } = setup();
    const first = await service.open(PERIOD, 'u1');
    expect(first.documents).toEqual({ from: '2025-10-01', to: '2026-12-31' });
    await service.saveDraft(
      first.id,
      { version: 0, rows: [draftAt(first, 0, { note: 'x' })] },
      'u1',
    );
    const { web } = store[0].snapshot as { web: { documents?: object } };
    delete web.documents;
    const again = await service.open(PERIOD, 'u1');
    expect(exporter.collect).toHaveBeenCalledTimes(2);
    expect(exporter.collect).toHaveBeenLastCalledWith(
      expect.anything(),
      'u1',
      expect.any(Number),
      true,
    );
    expect(again.documents).toEqual(first.documents);
    expect(again.draft[0].cells).toEqual({ note: 'x' });
  });

  it('danh sách đang điền dở: chỉ phiên có ô đã điền, chỉ của người gọi', async () => {
    const { service, batches } = setup();
    const row = {
      id: 's1',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      caseIds: [],
      caseCodes: [],
      savedAt: new Date('2026-12-31T01:00:00Z'),
    };
    batches.query.mockResolvedValueOnce([
      { ...row, draft: [{ cells: { note: 'x' } }, { cells: {} }] },
      { ...row, id: 's2', draft: [{ cells: {} }] },
    ]);
    expect(await service.list('u1')).toEqual([
      { ...row, filled: 1, savedAt: '2026-12-31T01:00:00.000Z' },
    ]);
    expect(batches.query).toHaveBeenCalledWith(expect.any(String), ['u1']);
  });

  it('chỉ có ghi chú riêng: mở lại vẫn lấy số liệu mới, không gửi đi kiểm tra', async () => {
    const { service, exporter } = setup();
    const first = await service.open(PERIOD, 'u1');
    const keys = first.sheets[0].columns.map((c) => c.key);
    expect(keys[keys.indexOf('verdict') + 1]).toBe('memo');
    const rows = [draftAt(first, 0, { memo: 'hỏi lại' })];
    await service.saveDraft(first.id, { version: 0, rows }, 'u1');
    const again = await service.open(PERIOD, 'u1');
    expect(exporter.collect).toHaveBeenCalledTimes(2);
    expect(again.draft).toEqual(rows);
    await expect(
      service.preview(first.id, again.version, 'u1'),
    ).rejects.toThrow('Chưa điền ô nào');
  });

  it('hai tab: bản cũ không ghi đè, trả 409', async () => {
    const { service, store } = setup();
    const view = await service.open(PERIOD, 'u1');
    const save = (note: string) =>
      service.saveDraft(
        view.id,
        { version: 0, rows: [draftAt(view, 0, { note })] },
        'u1',
      );
    await expect(save('tab 1')).resolves.toMatchObject({ version: 1 });
    await expect(save('tab 2')).rejects.toThrow(ConflictException);
    expect(store[0].draft![0].cells.note).toBe('tab 1');
    await expect(service.preview(view.id, 0, 'u1')).rejects.toThrow(
      ConflictException,
    );
    await expect(service.refresh(view.id, 0, 'u1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('người khác không đọc, không ghi được; phiên lạ báo không tìm thấy', async () => {
    const { service } = setup();
    const view = await service.open(PERIOD, 'u1');
    await expect(service.get(view.id, 'u2')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.saveDraft(view.id, { version: 0, rows: [] }, 'u2'),
    ).rejects.toThrow(ForbiddenException);
    await expect(service.preview(view.id, 0, 'u2')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.get('khác', 'u1')).rejects.toThrow(NotFoundException);
    await expect(service.open(PERIOD, null)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('mất quyền sao kê sau khi mở: lấy lại số liệu theo quyền mới', async () => {
    const { service, access, exporter } = setup();
    const view = await service.open(PERIOD, 'u1');
    access.bank = false;
    const now = await service.get(view.id, 'u1');
    expect(exporter.collect).toHaveBeenCalledTimes(2);
    expect(now.access.bank).toBe(false);
  });

  it('làm mới: khoản đã có phiếu thu chi thì báo hàng phải chuyển, không mất ô', async () => {
    const { service, sources } = setup();
    const view = await service.open(PERIOD, 'u1');
    const index = rowOf(view, 'Môi giới M');
    await service.saveDraft(
      view.id,
      { version: 0, rows: [draftAt(view, index, NEW)] },
      'u1',
    );
    sources.vouchers.push({
      ...sources.vouchers[2],
      id: 'v7',
      code: 'PC-7',
      amount: 300_000,
      caseIds: ['c1'],
    });
    sources.cash.push({ debtId: 'd5', voucherId: 'v7', amount: 300_000 });
    const now = await service.refresh(view.id, 1, 'u1');
    expect(now.version).toBe(2);
    expect(now.moved).toHaveLength(1);
    expect(now.draft).toEqual([
      expect.objectContaining({ id: now.moved[0], cells: NEW }),
    ]);
  });

  it('kiểm tra: chưa điền thì báo; có điền thì gửi đúng hàng, không kèm file', async () => {
    const { service, previewer } = setup();
    const view = await service.open(PERIOD, 'u1');
    await expect(service.preview(view.id, 0, 'u1')).rejects.toThrow(
      BadRequestException,
    );
    const row = draftAt(view, rowOf(view, 'Môi giới M'), NEW);
    await service.saveDraft(view.id, { version: 0, rows: [row] }, 'u1');
    await service.preview(view.id, 1, 'u1');
    const [input] = previewer.preview.mock.calls[0];
    expect(input.file).toBeNull();
    expect(input.parsed.workRows).toHaveLength(1);
    expect(Object.values(input.draftKeys)).toEqual([row.id]);
  });

  it('cùng ô điền thì web và Excel ra cùng thay đổi, cùng lỗi', async () => {
    const { service, previewer, store, cases, sources } = setup();
    const view = await service.open(PERIOD, 'u1');
    const at = (party: string) => rowOf(view, party);
    const fills: [number, WebDraftRow['cells']][] = [
      [at('Môi giới M'), NEW],
      [at('Vật tư xuất kho'), { newAmount: 5 }],
      [at('Khách A') + 1, { statementCode: 'NH-2', invoiceCode: 'K26-7' }],
    ];
    await service.saveDraft(
      view.id,
      { version: 0, rows: fills.map(([i, c]) => draftAt(view, i, c)) },
      'u1',
    );
    await service.preview(view.id, 1, 'u1');

    const wb = new ExcelJS.Workbook();
    addReconciliationGarageWorkSheets(wb, {
      cases,
      rows: buildWorkRows(cases, sources),
      sources,
      access: FULL,
    });
    const columns = view.sheets[0].columns.filter((c) => c.key !== 'memo');
    for (const [i, cells] of fills) {
      for (const [key, value] of Object.entries(cells)) {
        wb
          .getWorksheet('Đối soát')!
          .getCell(
            WORK_FIRST_ROW + i,
            columns.findIndex((c) => c.key === key) + 1,
          ).value =
          key === 'newDate' ? new Date(`${String(value)}T00:00:00Z`) : value;
      }
    }
    const read = (rows: ReturnType<typeof readWorkSheet>) => {
      const out = readWorkRows({
        snapshot: store[0].snapshot as never,
        rows: rows!,
        current: { vouchers: new Map(), groups: new Map() },
      });
      const plain = ({ id, ...c }: ReconciliationGarageChange) => ({
        ...c,
        id: id.replace(/\d+/, 'n'),
        rowNumber: 0,
      });
      return {
        changes: out.changes.map(plain),
        errors: out.errors.map((e) => ({ ...e, rowNumber: 0 })),
        invoices: out.invoices.map((e) => ({ ...e, rowNumber: 0 })),
      };
    };
    const web = read(previewer.preview.mock.calls[0][0].parsed.workRows);
    expect(web).toEqual(read(readWorkSheet(wb)));
    expect(web.changes.length).toBeGreaterThan(0);
    expect(web.errors.length).toBeGreaterThan(0);
    expect(web.invoices).toHaveLength(1);
  });
});
