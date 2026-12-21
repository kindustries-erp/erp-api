import { BadRequestException } from '@nestjs/common';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseInvoiceLineGarage } from '../entities/case-invoice-line-garage.entity';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import { CaseInvoiceLineService } from './case-invoice-line.service';

type Row = Record<string, unknown>;

/**
 * Kho giả cho `case_invoice_lines_garage` và `case_lines_garage`; transaction giả trả kho về bản chép khi
 * callback ném lỗi. Chạy service, helper tính tiền và store thật.
 */
function setup(
  opts: { enabled?: boolean; total?: string; invoice?: Row[] } = {},
) {
  const header = {
    id: 'c1',
    separateInvoiceLines: opts.enabled ?? true,
    totalAmountWithTax: opts.total ?? '1458000.00',
  };
  let db = {
    header,
    invoice: (opts.invoice ?? []) as Row[],
    actual: [
      {
        id: 'a1',
        caseId: 'c1',
        lineNumber: 1,
        description: null,
        productCode: 'DV01',
        productName: 'Sơn cản trước',
        productTypeCode: 'DV',
        unitName: 'Lần',
        quantity: '1.0000',
        unitPrice: '1000000.00',
        taxRate: '8.00',
        amountWithTax: '1080000.00',
        externalDeletedAt: null,
        overrides: {},
      },
      {
        id: 'a2',
        caseId: 'c1',
        lineNumber: 2,
        description: null,
        productCode: 'PT01',
        productName: 'Cản trước',
        productTypeCode: 'PT',
        unitName: 'Cái',
        quantity: '1.0000',
        unitPrice: '500000.00',
        taxRate: '8.00',
        amountWithTax: '540000.00',
        externalDeletedAt: null,
        overrides: {},
      },
      {
        id: 'a3',
        caseId: 'c1',
        lineNumber: 3,
        productName: 'Dòng đã xóa ở V2',
        amountWithTax: '999.00',
        externalDeletedAt: null,
        overrides: { _deleted: true },
      },
    ] as Row[],
  };
  let seq = 0;
  const match = (r: Row, where: Row) =>
    Object.entries(where).every(([k, v]) => r[k] === v);
  const m = {
    find: jest.fn((entity: unknown, o: { where: Row }) =>
      Promise.resolve(
        (entity === CaseInvoiceLineGarage ? db.invoice : db.actual)
          .filter((r) => match(r, o.where))
          .sort((a, b) => Number(a.lineNumber) - Number(b.lineNumber)),
      ),
    ),
    create: jest.fn((_e: unknown, v: Row) => ({ ...v })),
    save: jest.fn((entity: unknown, rows: Row[]) => {
      expect(entity).toBe(CaseInvoiceLineGarage);
      for (const r of rows) db.invoice.push({ id: `n${++seq}`, ...r });
      return Promise.resolve(rows);
    }),
    update: jest.fn((entity: unknown, where: Row, patch: Row) => {
      if (entity === CaseGarage) {
        expect(where).toEqual({ id: db.header.id });
        db.header = { ...db.header, ...patch };
        return Promise.resolve();
      }
      expect(entity).toBe(CaseInvoiceLineGarage);
      db.invoice = db.invoice.map((r) =>
        match(r, where) ? { ...r, ...patch } : r,
      );
      return Promise.resolve();
    }),
  };
  const ds = {
    manager: m,
    transaction: async (cb: (mm: typeof m) => Promise<unknown>) => {
      const snapshot = structuredClone(db);
      try {
        return await cb(m);
      } catch (e) {
        db = snapshot;
        throw e;
      }
    },
  };
  const cases = {
    findOwned: jest.fn(() => Promise.resolve({ ...db.header })),
  };
  const svc = new CaseInvoiceLineService(ds as never, cases as never);
  return { svc, cases, db: () => db, m };
}

const oldLine: Row = {
  id: 'old1',
  caseId: 'c1',
  lineNumber: 1,
  productName: 'Bảo dưỡng',
  amountBeforeTax: '1350000.00',
  amountWithTax: '1458000.00',
  quantity: '1.0000',
  unitPrice: '1350000.00',
  taxRate: '8.00',
  lineDiscountAmount: null,
  isDeleted: false,
};

describe('CaseInvoiceLineService', () => {
  it('chưa bật chế độ thì không cho lưu', async () => {
    const { svc } = setup({ enabled: false });
    await expect(
      svc.replace('B1', 'c1', [{ productName: 'X', unitPrice: 1 }], 'u1'),
    ).rejects.toThrow('chưa bật');
  });

  it('tổng lệch tổng phiếu thì 400, bộ dòng cũ giữ nguyên', async () => {
    const { svc, db } = setup({ invoice: [{ ...oldLine }] });
    await expect(
      svc.replace(
        'B1',
        'c1',
        [{ productName: 'Bảo dưỡng', unitPrice: 1_000_000, taxRate: 8 }],
        'u1',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(db().invoice).toHaveLength(1);
    expect(db().invoice[0].isDeleted).toBe(false);
  });

  it('khớp tổng thì xóa mềm bộ cũ, lưu bộ mới, trả ảnh trước cho audit', async () => {
    const { svc, db, cases } = setup({ invoice: [{ ...oldLine }] });
    const res = await svc.replace(
      'B1',
      'c1',
      [
        {
          productName: 'Công sơn',
          productTypeCode: 'DV',
          quantity: 2,
          unitPrice: 500_000,
          lineDiscountAmount: 100_000,
          taxRate: 8,
        },
        {
          productName: 'Vật tư',
          productTypeCode: 'PT',
          unitPrice: 450_000,
          taxRate: 8,
        },
      ],
      'u1',
    );
    expect(cases.findOwned).toHaveBeenCalledWith(
      expect.anything(),
      'B1',
      'c1',
      true,
    );
    expect(db().invoice.find((r) => r.id === 'old1')).toMatchObject({
      isDeleted: true,
      updatedBy: 'u1',
    });
    expect(res.before.map((l) => l.id)).toEqual(['old1']);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({
      amountBeforeTax: 900_000,
      amountWithTax: 972_000,
      lineNumber: 1,
    });
    expect(res.summary).toMatchObject({
      enabled: true,
      total: 1_458_000,
      difference: 0,
      matched: true,
    });
  });

  it('mảng rỗng là xóa hết, khi đó chưa khớp (chưa đủ điều kiện Hoàn thành)', async () => {
    const { svc, db } = setup({ invoice: [{ ...oldLine }] });
    const res = await svc.replace('B1', 'c1', [], 'u1');
    expect(res.items).toEqual([]);
    expect(res.summary.matched).toBe(false);
    expect(db().invoice.every((r) => r.isDeleted)).toBe(true);
  });

  it('dòng thiếu tên lẫn diễn giải, hoặc chiết khấu vượt thành tiền thì 400', async () => {
    const { svc } = setup();
    await expect(
      svc.replace('B1', 'c1', [{ unitPrice: 1_458_000 }], 'u1'),
    ).rejects.toThrow('cần tên');
    await expect(
      svc.replace(
        'B1',
        'c1',
        [{ productName: 'X', unitPrice: 10, lineDiscountAmount: 20 }],
        'u1',
      ),
    ).rejects.toThrow('chiết khấu vượt');
  });

  it('bản nháp từ dòng thực làm bỏ dòng đã xóa, chia chiết khấu cả phiếu và khớp tổng, không ghi DB', async () => {
    const { svc, m } = setup();
    const draft = await svc.draftFromActual('B1', 'c1');
    expect(draft.items.map((d) => d.sourceLineId)).toEqual(['a1', 'a2']);
    expect(draft.items[0]).toMatchObject({
      unitPrice: 1_000_000,
      lineDiscountAmount: 100_000,
      amountWithTax: 972_000,
    });
    expect(draft.summary.matched).toBe(true);
    expect(m.save).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });

  it('đọc danh sách: chế độ tắt vẫn trả dòng đã lưu nhưng summary enabled=false', async () => {
    const { svc } = setup({ enabled: false, invoice: [{ ...oldLine }] });
    const res = await svc.list('B1', 'c1');
    expect(res.items).toHaveLength(1);
    expect(res.summary).toMatchObject({ enabled: false, matched: true });
  });

  const matchedItems = [
    {
      productName: 'Bảo dưỡng',
      unitPrice: 1_350_000,
      taxRate: 8,
    },
  ];

  it('bật chế độ và lưu dòng trong cùng một lần gọi', async () => {
    const { svc, db } = setup({ enabled: false });
    const res = await svc.replace('B1', 'c1', matchedItems, 'u1', true);
    expect(db().header.separateInvoiceLines).toBe(true);
    expect(db().invoice.filter((r) => !r.isDeleted)).toHaveLength(1);
    expect(res.separateInvoiceLines).toEqual({ before: false, after: true });
    expect(res.summary).toMatchObject({ enabled: true, matched: true });
  });

  it('bật chế độ mà tổng lệch thì 400, cờ và dòng cũ giữ nguyên', async () => {
    const { svc, db } = setup({ enabled: false, invoice: [{ ...oldLine }] });
    await expect(
      svc.replace(
        'B1',
        'c1',
        [{ productName: 'X', unitPrice: 1_000, taxRate: 8 }],
        'u1',
        true,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(db().header.separateInvoiceLines).toBe(false);
    expect(db().invoice[0].isDeleted).toBe(false);
  });

  it('bật chế độ với mảng rỗng: ghi cờ, chưa khớp tổng', async () => {
    const { svc, db } = setup({ enabled: false });
    const res = await svc.replace('B1', 'c1', [], 'u1', true);
    expect(db().header.separateInvoiceLines).toBe(true);
    expect(res.summary).toMatchObject({ enabled: true, matched: false });
  });

  it('tắt chế độ mà còn gửi dòng thì 400, cờ giữ nguyên', async () => {
    const { svc, db } = setup();
    await expect(
      svc.replace('B1', 'c1', matchedItems, 'u1', false),
    ).rejects.toThrow('chưa bật');
    expect(db().header.separateInvoiceLines).toBe(true);
  });

  it('tắt chế độ: chỉ ghi cờ, dòng đã lưu giữ nguyên để bật lại', async () => {
    const { svc, db, m } = setup({ invoice: [{ ...oldLine }] });
    const res = await svc.replace('B1', 'c1', [], 'u1', false);
    expect(db().header.separateInvoiceLines).toBe(false);
    expect(db().invoice[0].isDeleted).toBe(false);
    expect(m.save).not.toHaveBeenCalled();
    expect(res.separateInvoiceLines).toEqual({ before: true, after: false });
    expect(res.items).toHaveLength(1);
    expect(res.summary.enabled).toBe(false);
  });

  it('không gửi cờ thì giữ nguyên, không ghi header', async () => {
    const { svc, m } = setup();
    await svc.replace('B1', 'c1', matchedItems, 'u1');
    expect(m.update).not.toHaveBeenCalledWith(
      CaseGarage,
      expect.anything(),
      expect.anything(),
    );
  });
});
