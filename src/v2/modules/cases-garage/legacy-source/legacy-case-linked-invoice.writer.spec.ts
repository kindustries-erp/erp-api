import { BadRequestException, NotFoundException } from '@nestjs/common';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraCaseLinkedInvoice } from '@/kgara-api-core/entities/kgara_case_linked_invoice.entity';
import {
  deleteLegacyLinkedInvoice,
  insertLegacyLinkedInvoices,
  lockLegacyLinkedInvoice,
  refreshLegacyOjDebtFlag,
} from './legacy-case-linked-invoice.writer';

const CASE = 'case-1';
const INVOICES = [
  { id: 'out1', direction: 'OUT', isDeleted: false },
  { id: 'out2', direction: 'OUT', isDeleted: false },
  { id: 'in1', direction: 'IN', isDeleted: false },
  { id: 'gone', direction: 'OUT', isDeleted: true },
];

function manager(opts: { linked?: string[] } = {}) {
  const m = {
    query: jest.fn((_sql: string, [ids]: [string[]]) =>
      Promise.resolve(INVOICES.filter((i) => ids.includes(i.id))),
    ),
    find: jest.fn(() =>
      Promise.resolve(
        (opts.linked ?? []).map((invoiceId) => ({
          id: `l-${invoiceId}`,
          invoiceId,
        })),
      ),
    ),
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    create: jest.fn((_e: unknown, v: object) => ({ ...v })),
    save: jest.fn((_e: unknown, v: { invoiceId: string }) =>
      Promise.resolve({ id: `new-${v.invoiceId}`, ...v }),
    ),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  return { m, em: m as never };
}

describe('insertLegacyLinkedInvoices', () => {
  it('mặc định OUT, gửi lặp chỉ ghi một dòng, bỏ qua hóa đơn đã gắn', async () => {
    const { m, em } = manager({ linked: ['out2'] });
    const result = await insertLegacyLinkedInvoices(em, CASE, [
      { invoiceId: 'out1', note: '  ghi chú ' },
      { invoiceId: 'out1' },
      { invoiceId: 'out2' },
      { invoiceId: 'in1', linkType: 'IN' },
    ]);
    expect(m.query.mock.calls[0][1]).toEqual([['out1', 'out2', 'in1']]);
    expect(result.skippedInvoiceIds).toEqual(['out2']);
    expect(result.created).toEqual([
      expect.objectContaining({
        id: 'new-out1',
        caseDbId: CASE,
        linkType: 'OUT',
        note: 'ghi chú',
      }),
      expect.objectContaining({ id: 'new-in1', linkType: 'IN', note: null }),
    ]);
    expect(m.save).toHaveBeenCalledTimes(2);
  });

  it('danh sách rỗng thì không đọc, không ghi', async () => {
    const { m, em } = manager();
    await expect(insertLegacyLinkedInvoices(em, CASE, [])).resolves.toEqual({
      created: [],
      skippedInvoiceIds: [],
    });
    expect(m.query).not.toHaveBeenCalled();
  });

  it.each([
    ['không tồn tại', [{ invoiceId: 'khong-co' }], 'không tồn tại'],
    ['đã xóa', [{ invoiceId: 'gone' }], 'đã xóa'],
    ['đầu vào gắn là đầu ra', [{ invoiceId: 'in1' }], 'không khớp chiều'],
    [
      'đầu ra gắn là đầu vào',
      [{ invoiceId: 'out2', linkType: 'IN' as const }],
      'không khớp chiều',
    ],
  ])('chặn hóa đơn %s, không ghi dòng nào', async (_n, items, message) => {
    const { m, em } = manager();
    const run = insertLegacyLinkedInvoices(em, CASE, [
      { invoiceId: 'out1' },
      ...items,
    ]);
    await expect(run).rejects.toThrow(BadRequestException);
    await expect(run).rejects.toThrow(message);
    expect(m.save).not.toHaveBeenCalled();
  });
});

describe('lock và delete liên kết', () => {
  it('khóa theo cả mã liên kết và mã phiếu', async () => {
    const { m, em } = manager();
    m.findOne.mockResolvedValue({
      id: 'l1',
      caseDbId: CASE,
      invoiceId: 'out1',
      linkType: 'OUT',
    });
    await expect(
      lockLegacyLinkedInvoice(em, CASE, 'l1'),
    ).resolves.toMatchObject({
      id: 'l1',
      note: null,
    });
    expect(m.findOne).toHaveBeenCalledWith(KgaraCaseLinkedInvoice, {
      where: { id: 'l1', caseDbId: CASE },
      lock: { mode: 'pessimistic_write' },
    });
    m.findOne.mockResolvedValue(null);
    await expect(lockLegacyLinkedInvoice(em, CASE, 'x')).resolves.toBeNull();
  });

  it('xóa đúng một dòng của phiếu, không đúng thì NotFound', async () => {
    const { m, em } = manager();
    await deleteLegacyLinkedInvoice(em, CASE, 'l1');
    expect(m.delete).toHaveBeenCalledWith(KgaraCaseLinkedInvoice, {
      id: 'l1',
      caseDbId: CASE,
    });
    m.delete.mockResolvedValue({ affected: 0 });
    await expect(deleteLegacyLinkedInvoice(em, CASE, 'l1')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('refreshLegacyOjDebtFlag (luật V1)', () => {
  const run = (
    kgara: Record<string, unknown> | null,
    hasActiveOut: boolean,
  ) => {
    const { m, em } = manager();
    let row = kgara ? { ...kgara } : null;
    m.findOne.mockImplementation(() => Promise.resolve(row));
    m.query.mockResolvedValue([{ has: hasActiveOut }] as never);
    m.update.mockImplementation((_e: unknown, _id: unknown, patch: object) => {
      row = { ...row, ...patch };
      return Promise.resolve({ affected: 1 });
    });
    return { m, result: refreshLegacyOjDebtFlag(em, CASE) };
  };

  it('OJ có hóa đơn đầu ra còn hiệu lực: vào công nợ (false)', async () => {
    const { m, result } = run(
      { id: CASE, classification: 'OJ', excludeFromDebt: true },
      true,
    );
    await expect(result).resolves.toBe(false);
    expect(m.update).toHaveBeenCalledWith(KgaraCase, CASE, {
      excludeFromDebt: false,
    });
  });

  it('OJ hết hóa đơn đầu ra: ra khỏi công nợ (true)', async () => {
    const { result } = run(
      { id: CASE, classification: 'OJ_NGOAI', excludeFromDebt: false },
      false,
    );
    await expect(result).resolves.toBe(true);
  });

  it('cờ không đổi hoặc không phải OJ thì null, không ghi', async () => {
    const same = run(
      { id: CASE, classification: 'OJ', excludeFromDebt: true },
      false,
    );
    await expect(same.result).resolves.toBeNull();
    expect(same.m.update).not.toHaveBeenCalled();
    const notOj = run(
      { id: CASE, classification: 'SUA_CHUA', excludeFromDebt: false },
      false,
    );
    await expect(notOj.result).resolves.toBeNull();
    expect(notOj.m.update).not.toHaveBeenCalled();
  });
});
