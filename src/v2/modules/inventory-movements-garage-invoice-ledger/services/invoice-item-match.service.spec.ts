import { BadRequestException, NotFoundException } from '@nestjs/common';

import { InvoiceItemLinkGarage } from '../entities/invoice-item-link-garage.entity';
import { ItemInvoiceAliasGarage } from '../entities/item-invoice-alias-garage.entity';
import {
  aliasOf,
  type InvoiceLineRow,
  InvoiceItemMatchService,
  lineUnitCost,
} from './invoice-item-match.service';

const line = (patch: Partial<InvoiceLineRow> = {}): InvoiceLineRow => ({
  id: 'ii1',
  invoiceId: 'inv1',
  direction: 'IN',
  description: 'Lọc dầu Toyota',
  itemCode: null,
  unit: 'Cái',
  quantity: '2.000',
  unitPrice: '150000',
  preVatAmount: '300000',
  ...patch,
});

function build(setup: {
  lines?: InvoiceLineRow[];
  catalog?: string[];
  aliases?: Array<Partial<ItemInvoiceAliasGarage>>;
  item?: { itemCode: string } | null;
}) {
  const saved: unknown[] = [];
  const builder = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn(async () => setup.item ?? null),
  };
  const insert = {
    insert: jest.fn().mockReturnThis(),
    into: jest.fn().mockReturnThis(),
    values: jest.fn((rows: unknown) => {
      saved.push(rows);
      return insert;
    }),
    orIgnore: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    execute: jest.fn(async () => ({
      raw: [saved[saved.length - 1]].flat().map(() => ({ id: 'x' })),
    })),
  };
  const manager = {
    createQueryBuilder: jest.fn(() => insert),
    query: jest.fn(async (sql: string) =>
      sql.includes('"items_garage"')
        ? (setup.catalog ?? []).map((itemCode) => ({ itemCode }))
        : (setup.lines ?? []),
    ),
    find: jest.fn(async () => setup.aliases ?? []),
    create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
    save: jest.fn(async (_entity: unknown, rows: unknown) => {
      saved.push(rows);
      return rows;
    }),
    update: jest.fn(),
    delete: jest.fn(),
    getRepository: jest.fn(() => ({ createQueryBuilder: () => builder })),
  };
  return {
    service: new InvoiceItemMatchService(),
    manager,
    saved,
    builder,
    insert,
  };
}

describe('lineUnitCost / aliasOf', () => {
  it('lấy đơn giá; thiếu thì chia thành tiền trước thuế cho số lượng', () => {
    expect(lineUnitCost(line())).toBe(150000);
    expect(lineUnitCost(line({ unitPrice: null }))).toBe(150000);
    expect(
      lineUnitCost(
        line({ unitPrice: '0', quantity: '3', preVatAmount: '100' }),
      ),
    ).toBe(33.33);
    expect(lineUnitCost(line({ unitPrice: null, quantity: '0' }))).toBe(0);
  });

  it('tên chuẩn hóa không phân biệt dấu và hoa thường', () => {
    expect(aliasOf('  LỌC DẦU  Toyota ')).toBe(aliasOf('lọc dầu toyota'));
    expect(aliasOf(null)).toBe('');
  });
});

describe('InvoiceItemMatchService.autoMatch', () => {
  it('mã trên hóa đơn trùng mã danh mục (không phân biệt hoa thường): ghép theo mã chuẩn', async () => {
    const { service, manager, saved, insert } = build({
      lines: [line({ itemCode: ' pt-000001 ' })],
      catalog: ['PT-000001'],
    });
    expect(await service.autoMatch(manager as never, ['inv1'])).toBe(1);
    expect(insert.into).toHaveBeenCalledWith(InvoiceItemLinkGarage);
    expect(insert.orIgnore).toHaveBeenCalled();
    expect(saved[0]).toEqual([
      {
        invoiceId: 'inv1',
        invoiceItemId: 'ii1',
        direction: 'IN',
        itemCode: 'PT-000001',
        qty: '2.000',
        unitCost: '150000',
        status: 'MATCHED',
        matchedBy: 'AUTO',
      },
    ]);
  });

  it('không trùng mã thì ghép theo tên đã học cùng đơn vị', async () => {
    const { service, manager, saved } = build({
      lines: [line(), line({ id: 'ii2', unit: 'Bộ' })],
      aliases: [
        {
          aliasNormalized: aliasOf('Lọc dầu Toyota'),
          unit: 'cái',
          itemCode: 'PT-000009',
        },
      ],
    });
    expect(await service.autoMatch(manager as never, ['inv1'])).toBe(1);
    expect((saved[0] as { invoiceItemId: string }[])[0]).toMatchObject({
      invoiceItemId: 'ii1',
      itemCode: 'PT-000009',
    });
  });

  it('không khớp gì: không tạo liên kết, không tự tạo mã hàng', async () => {
    const { service, manager } = build({ lines: [line({ itemCode: 'LA' })] });
    expect(await service.autoMatch(manager as never, ['inv1'])).toBe(0);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('không có hóa đơn hoặc không còn dòng chưa ghép: không tra danh mục', async () => {
    const { service, manager } = build({ lines: [] });
    expect(await service.autoMatch(manager as never, [])).toBe(0);
    expect(await service.autoMatch(manager as never, ['inv1'])).toBe(0);
    expect(manager.find).not.toHaveBeenCalled();
  });
});

describe('InvoiceItemMatchService: ghép tay', () => {
  it('requireItem: mã không có trong danh mục -> 400', async () => {
    const { service, manager } = build({ item: null });
    await expect(
      service.requireItem(manager as never, 'PT-X'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requireItem: tra không phân biệt hoa thường, trả mã chuẩn', async () => {
    const { service, manager, builder } = build({
      item: { itemCode: 'PT-000001' },
    });
    const item = await service.requireItem(manager as never, ' pt-000001 ');
    expect(item.itemCode).toBe('PT-000001');
    expect(builder.andWhere).toHaveBeenCalledWith(expect.any(String), {
      code: 'PT-000001',
    });
  });

  it('findLine: không thấy dòng -> 404', async () => {
    const { service, manager } = build({ lines: [] });
    await expect(
      service.findLine(manager as never, 'ii1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('learnAlias: tên mới thì lưu kèm đơn vị và người ghép', async () => {
    const { service, manager, saved } = build({});
    await service.learnAlias(manager as never, line(), 'PT-000001', 'u1');
    expect(saved[0]).toEqual({
      itemCode: 'PT-000001',
      aliasNormalized: aliasOf('Lọc dầu Toyota'),
      unit: 'Cái',
      createdBy: 'u1',
    });
  });

  it('learnAlias: tên đã học cho mã khác thì chuyển sang mã mới; cùng mã thì không ghi', async () => {
    const existing = {
      id: 'a1',
      aliasNormalized: aliasOf('Lọc dầu Toyota'),
      unit: 'CÁI',
      itemCode: 'PT-OLD',
    };
    const first = build({ aliases: [existing] });
    await first.service.learnAlias(
      first.manager as never,
      line(),
      'PT-NEW',
      null,
    );
    expect(first.manager.update).toHaveBeenCalledWith(
      ItemInvoiceAliasGarage,
      { id: 'a1' },
      { itemCode: 'PT-NEW' },
    );
    expect(first.manager.save).not.toHaveBeenCalled();

    const same = build({ aliases: [existing] });
    await same.service.learnAlias(
      same.manager as never,
      line(),
      'PT-OLD',
      null,
    );
    expect(same.manager.update).not.toHaveBeenCalled();
    expect(same.manager.save).not.toHaveBeenCalled();
  });

  it('learnAlias: dòng không có tên thì bỏ qua', async () => {
    const { service, manager } = build({});
    await service.learnAlias(
      manager as never,
      line({ description: ' ' }),
      'PT-1',
      null,
    );
    expect(manager.find).not.toHaveBeenCalled();
  });
});

describe('InvoiceItemMatchService.rebindOrphans', () => {
  const link = (patch: Partial<InvoiceItemLinkGarage>) =>
    ({
      direction: 'IN',
      itemCode: 'PT-1',
      qty: '2.000',
      unitCost: '100',
      postingId: null,
      ...patch,
    }) as InvoiceItemLinkGarage;

  it('dòng tạo lại cùng mã, cùng số lượng, cùng đơn giá: chuyển liên kết đã ghi sổ sang dòng mới', async () => {
    const { service, manager } = build({});
    const posted = link({
      id: 'old',
      invoiceItemId: 'gone',
      status: 'POSTED',
      postingId: 'p1',
    });
    const fresh = link({
      id: 'new',
      invoiceItemId: 'ii2',
      status: 'MATCHED',
      matchedBy: 'AUTO',
      qty: '2',
    });
    const out = await service.rebindOrphans(
      manager as never,
      [posted, fresh],
      new Set(['ii2']),
    );
    expect(manager.delete).toHaveBeenCalledWith(InvoiceItemLinkGarage, {
      id: 'new',
    });
    expect(out).toEqual([posted]);
    expect(posted).toMatchObject({ invoiceItemId: 'ii2', postingId: 'p1' });
  });

  it('dòng thay thế tạo lại: dòng mới tự ghép vào món trên hóa đơn vẫn nhận lại liên kết cũ', async () => {
    const { service, manager } = build({});
    const posted = link({
      id: 'old',
      invoiceItemId: 'gone',
      status: 'POSTED',
      postingId: 'p1',
      itemCode: 'PT-1',
      invoiceItemCode: 'HD-B1',
    });
    const fresh = link({
      id: 'new',
      invoiceItemId: 'ii2',
      status: 'MATCHED',
      matchedBy: 'AUTO',
      itemCode: 'HD-B1',
    });
    const out = await service.rebindOrphans(
      manager as never,
      [posted, fresh],
      new Set(['ii2']),
    );
    expect(out).toEqual([posted]);
    expect(posted).toMatchObject({ invoiceItemId: 'ii2', itemCode: 'PT-1' });
  });

  it('khác số lượng hoặc khác mã: giữ nguyên để đảo rồi ghi lại', async () => {
    const { service, manager } = build({});
    const posted = link({
      id: 'old',
      invoiceItemId: 'gone',
      status: 'POSTED',
      postingId: 'p1',
    });
    const fresh = link({
      id: 'new',
      invoiceItemId: 'ii2',
      status: 'MATCHED',
      matchedBy: 'AUTO',
      qty: '3',
    });
    const out = await service.rebindOrphans(
      manager as never,
      [posted, fresh],
      new Set(['ii2']),
    );
    expect(manager.delete).not.toHaveBeenCalled();
    expect(out).toHaveLength(2);
    expect(posted.invoiceItemId).toBe('gone');
  });
});

describe('InvoiceItemMatchService.resolveInvoiceItem', () => {
  const real = {
    itemCode: 'PT-1',
    itemName: 'Má phanh',
    unit: 'Bộ',
    itemType: 'PT',
    itemGroup: 'PHU-TUNG',
    inventoryAccountId: 'acc-156',
    isInvoiceOnly: false,
  };
  function setup(found: object[] = [], byCode: object | null = null) {
    const repo = {
      find: jest.fn(async () => found),
      create: jest.fn((data: object) => ({ ...data })),
      save: jest.fn(async (row: object) => row),
      createQueryBuilder: () => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn(async () => byCode),
      }),
    };
    const manager = { getRepository: jest.fn(() => repo) };
    return { service: new InvoiceItemMatchService(), manager, repo };
  }

  it('chưa có món cùng tên: tạo món chỉ có trên hóa đơn, lấy loại, nhóm và tài khoản theo hàng thực', async () => {
    const { service, manager, repo } = setup();
    const item = await service.resolveInvoiceItem(
      manager as never,
      line({ description: '  Lọc  gió  Toyota ' }),
      real as never,
    );
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(item).toMatchObject({
      itemName: 'Lọc gió Toyota',
      unit: 'Cái',
      itemType: 'PT',
      itemGroup: 'PHU-TUNG',
      inventoryAccountId: 'acc-156',
      isInvoiceOnly: true,
    });
    expect(item.itemCode).toMatch(/^HD-[0-9A-F]{8}$/);
  });

  it('đã có món cùng tên và đơn vị: dùng lại, không tạo thêm', async () => {
    const existing = { itemCode: 'HD-AAAA1111', unit: 'cái' };
    const { service, manager, repo } = setup([
      { itemCode: 'HD-KHAC', unit: 'Bộ' },
      existing,
    ]);
    await expect(
      service.resolveInvoiceItem(manager as never, line(), real as never),
    ).resolves.toBe(existing);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('chọn sẵn mã: phải là món chỉ có trên hóa đơn', async () => {
    const ok = setup([], { itemCode: 'HD-1', isInvoiceOnly: true });
    await expect(
      ok.service.resolveInvoiceItem(
        ok.manager as never,
        line(),
        real as never,
        'hd-1',
      ),
    ).resolves.toMatchObject({ itemCode: 'HD-1' });
    const bad = setup([], { itemCode: 'PT-2', isInvoiceOnly: false });
    await expect(
      bad.service.resolveInvoiceItem(
        bad.manager as never,
        line(),
        real as never,
        'PT-2',
      ),
    ).rejects.toThrow('hàng trong kho thật');
  });

  it('hàng thực không được là món chỉ có trên hóa đơn; dòng không tên thì không tạo được', async () => {
    const { service, manager } = setup();
    await expect(
      service.resolveInvoiceItem(manager as never, line(), {
        ...real,
        isInvoiceOnly: true,
      } as never),
    ).rejects.toThrow('chọn mã hàng thực');
    await expect(
      service.resolveInvoiceItem(
        manager as never,
        line({ description: '  ' }),
        real as never,
      ),
    ).rejects.toThrow('không có tên hàng');
  });
});
