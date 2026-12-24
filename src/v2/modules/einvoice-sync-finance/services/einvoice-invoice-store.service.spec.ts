import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { FinanceInvoiceItem } from '@/v2/modules/invoices-finance/entities/finance-invoice-item.entity';

import {
  EinvoiceInvoiceStore,
  invoiceNeedsDetail,
} from './einvoice-invoice-store.service';

const raw = {
  __taxInvoiceType: 'STANDARD' as const,
  shdon: 1847,
  khhdon: 'C26MSP',
  tdlap: '2026-12-10T00:00:00.000+07:00',
  tthai: 1,
  ttxly: 5,
  nbmst: '0101',
  nmmst: '0202',
  tgtttbso: 1080,
};

function setup() {
  const repo = {
    findOne: jest.fn(),
    update: jest.fn(),
    create: jest.fn((v) => v),
    save: jest.fn(async (v) => ({ id: 'new-id', ...v })),
  };
  const manager: any = {
    query: jest.fn(async () => []),
    getRepository: jest.fn(() => repo),
    findOne: jest.fn(),
    find: jest.fn(async () => []),
    update: jest.fn(),
    delete: jest.fn(),
    save: jest.fn(),
    create: jest.fn((_e, v) => v),
  };
  const dataSource: any = {
    transaction: jest.fn((cb) => cb(manager)),
    getRepository: jest.fn(() => repo),
  };
  const branches = {
    resolve: jest.fn(async () => 'branch-1'),
    preload: jest.fn(),
  };
  const mirror = { mirror: jest.fn() };
  const store = new EinvoiceInvoiceStore(
    dataSource,
    branches as any,
    mirror as any,
    { publish: jest.fn() } as any,
  );
  return { store, repo, manager, branches, mirror };
}

describe('EinvoiceInvoiceStore', () => {
  it('invoiceNeedsDetail: thiếu XML/diễn giải, hoặc 2/3 chưa có HĐ gốc', () => {
    const full = {
      xmlFileKey: 'k',
      description: 'd',
      relatedInvoiceNo: null,
      taxInvoiceStatus: 1,
    };
    expect(invoiceNeedsDetail(full)).toBe(false);
    expect(invoiceNeedsDetail({ ...full, xmlFileKey: null } as any)).toBe(true);
    expect(invoiceNeedsDetail(full, 3)).toBe(true);
    expect(invoiceNeedsDetail({ ...full, relatedInvoiceNo: '1' }, 3)).toBe(
      false,
    );
  });

  it('dòng mới: tạo với chi nhánh, số chuẩn hóa, mirror trong transaction', async () => {
    const { store, repo, mirror, manager } = setup();
    repo.findOne.mockResolvedValue(null);
    const res = await store.upsertListItem(raw, 'IN');
    expect(res).toEqual({
      id: 'new-id',
      created: true,
      needsDetail: true,
      conflict: undefined,
    });
    expect(repo.save.mock.calls[0][0]).toMatchObject({
      invoiceNo: '1847',
      source: 'PORTAL',
      branchIds: ['branch-1'],
      branchId: 'branch-1',
      invoiceNoNormalized: expect.any(String),
    });
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['new-id']);
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [expect.stringMatching(/^invoice-identity:IN:1847:/)],
    );
  });

  it('cùng khóa khác tiền: vẫn tạo, ghi nhận xung đột', async () => {
    const { store, repo } = setup();
    repo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'x', totalAmount: '999' });
    const res = await store.upsertListItem(raw, 'IN');
    expect(res.conflict).toEqual({
      invoiceNo: '1847',
      serialNo: 'C26MSP',
      existingTotal: '999',
      newTotal: '1080',
    });
  });

  it('đã có, trạng thái đổi: cập nhật + mirror; không đổi: không ghi', async () => {
    const { store, repo, mirror } = setup();
    const existing = {
      id: 'e1',
      taxInvoiceStatus: 1,
      taxProcessStatus: 5,
      taxInvoiceType: 'STANDARD',
      xmlFileKey: 'k',
      description: 'd',
      relatedInvoiceNo: null,
    };
    repo.findOne.mockResolvedValue(existing);
    expect(await store.upsertListItem(raw, 'IN')).toEqual({
      id: 'e1',
      created: false,
      needsDetail: false,
    });
    expect(repo.update).not.toHaveBeenCalled();
    expect(mirror.mirror).not.toHaveBeenCalled();

    const res = await store.upsertListItem({ ...raw, tthai: 3 }, 'IN');
    expect(repo.update).toHaveBeenCalledWith('e1', { taxInvoiceStatus: 3 });
    expect(mirror.mirror).toHaveBeenCalledTimes(1);
    expect(res.needsDetail).toBe(true);
  });

  it('applyDetail: dòng khớp cập nhật tại chỗ, dòng mới thêm, dòng thừa xóa, rồi mirror', async () => {
    const { store, manager, mirror } = setup();
    manager.findOne.mockResolvedValue({
      id: 'inv',
      direction: 'IN',
      description: null,
      totalAmount: '0',
      branchIds: ['b'],
      branchId: 'b',
    });
    manager.find.mockResolvedValue([
      { id: 'i1', description: 'Dầu máy', totalAmount: '100' },
      { id: 'i2', description: 'Bỏ', totalAmount: '1' },
    ]);
    const res = await store.applyDetail('inv', {
      header: { totalAmount: 300, description: 'Dầu máy' },
      items: [
        { description: 'Dầu máy', totalAmount: 200 },
        { description: 'Lọc gió', totalAmount: 100 },
      ],
    });
    expect(res.changed).toBe(true);
    expect(manager.delete).toHaveBeenCalledWith(
      FinanceInvoiceItem,
      expect.anything(),
    );
    expect(manager.update).toHaveBeenCalledWith(
      FinanceInvoiceItem,
      { id: 'i1' },
      expect.objectContaining({ totalAmount: '200' }),
    );
    expect(manager.save.mock.calls[0][1][0]).toMatchObject({
      invoiceId: 'inv',
      description: 'Lọc gió',
      totalAmount: '100',
    });
    expect(manager.update).toHaveBeenCalledWith(
      FinanceInvoice,
      { id: 'inv' },
      expect.objectContaining({ totalAmount: '300' }),
    );
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['inv']);
  });

  it('applyDetail: hóa đơn chưa có chi nhánh thì chọn lại', async () => {
    const { store, manager, branches } = setup();
    manager.findOne.mockResolvedValue({
      id: 'inv',
      direction: 'OUT',
      description: 'x',
      branchIds: [],
      branchId: null,
    });
    await store.applyDetail('inv', { header: {}, items: [] });
    expect(branches.resolve).toHaveBeenCalled();
    expect(manager.update).toHaveBeenCalledWith(
      FinanceInvoice,
      { id: 'inv' },
      { branchIds: ['branch-1'], branchId: 'branch-1' },
    );
  });

  describe('linkOriginal (HĐ thay thế/điều chỉnh → gốc 4/5)', () => {
    const current = {
      id: 'cur',
      invoiceNo: '20',
      direction: 'IN',
      taxInvoiceStatus: 3,
      invoiceDate: '2026-12-10',
    };

    it('điều chỉnh (3) → gốc 5, khóa dòng gốc, mirror cả hai', async () => {
      const { store, manager, mirror } = setup();
      manager.findOne.mockResolvedValue(current);
      manager.find.mockResolvedValue([
        {
          id: 'orig',
          invoiceNo: '10',
          invoiceDate: '2026-11-01',
          taxInvoiceStatus: 1,
        },
      ]);
      const original = await store.linkOriginal('cur', {
        shdgoc: '10',
        khhdgoc: 'C26',
        nbmst: '0101',
      });
      expect(manager.update).toHaveBeenCalledWith(
        FinanceInvoice,
        { id: 'cur' },
        { relatedInvoiceNo: '10', relatedSerialNo: 'C26' },
      );
      expect(manager.find.mock.calls[0][1]).toMatchObject({
        where: {
          invoiceNo: '10',
          serialNo: 'C26',
          sellerTaxCode: '0101',
          direction: 'IN',
        },
        lock: { mode: 'pessimistic_write' },
      });
      expect(manager.update).toHaveBeenCalledWith(
        FinanceInvoice,
        { id: 'orig' },
        { taxInvoiceStatus: 5 },
      );
      expect(original?.taxInvoiceStatus).toBe(5);
      expect(mirror.mirror).toHaveBeenCalledWith(manager, ['cur', 'orig']);
    });

    it('thay thế (2) → gốc 4', async () => {
      const { store, manager } = setup();
      manager.findOne.mockResolvedValue({ ...current, taxInvoiceStatus: 2 });
      manager.find.mockResolvedValue([
        { id: 'orig', invoiceDate: '2026-11-01' },
      ]);
      await store.linkOriginal('cur', { shdgoc: '10', khhdgoc: null });
      expect(manager.update).toHaveBeenCalledWith(
        FinanceInvoice,
        { id: 'orig' },
        { taxInvoiceStatus: 4 },
      );
    });

    it('trùng số khác năm: chọn bản gần nhất không muộn hơn HĐ hiện tại', async () => {
      const { store, manager } = setup();
      manager.findOne.mockResolvedValue(current);
      manager.find.mockResolvedValue([
        { id: 'y2027', invoiceDate: '2027-01-05' },
        { id: 'y2026', invoiceDate: '2026-03-01' },
        { id: 'y2025', invoiceDate: '2025-03-01' },
      ]);
      const original = await store.linkOriginal('cur', {
        shdgoc: '10',
        khhdgoc: null,
      });
      expect(original?.id).toBe('y2026');
    });

    it('không tìm thấy gốc: chỉ ghi số HĐ gốc, mirror HĐ hiện tại', async () => {
      const { store, manager, mirror } = setup();
      manager.findOne.mockResolvedValue(current);
      manager.find.mockResolvedValue([]);
      expect(
        await store.linkOriginal('cur', { shdgoc: '10', khhdgoc: null }),
      ).toBeNull();
      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(mirror.mirror).toHaveBeenCalledWith(manager, ['cur']);
    });

    it('HĐ hiện tại không phải 2/3: không làm gì', async () => {
      const { store, manager, mirror } = setup();
      manager.findOne.mockResolvedValue({ ...current, taxInvoiceStatus: 1 });
      expect(
        await store.linkOriginal('cur', { shdgoc: '10', khhdgoc: null }),
      ).toBeNull();
      expect(manager.update).not.toHaveBeenCalled();
      expect(mirror.mirror).not.toHaveBeenCalled();
    });
  });
});
