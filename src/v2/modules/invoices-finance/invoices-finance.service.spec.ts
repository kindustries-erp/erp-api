import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Invoice } from './entities/invoice.entity';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { QueryInvoiceDto } from './dto/query-invoice.dto';
import { InvoiceCommandService } from './services/finance-invoice-command.service';
import { InvoiceQueryService } from './services/finance-invoice-query.service';
import { InvoicesService } from './invoices-finance.service';
import { R2Service } from '@/r2/r2.service';
import { INVOICE_MESSAGES } from './invoice-messages';

describe('InvoicesService', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const row = {
    id: 'id-1',
    status: 'DRAFT',
    isDeleted: false,
    createdAt,
    updatedAt: createdAt,
  } as Invoice;

  let query: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findColumnOptions: jest.Mock;
    findItems: jest.Mock;
    findAmounts: jest.Mock;
    findExistingBranchIds: jest.Mock;
    findBranches: jest.Mock;
    findCategories: jest.Mock;
    isSelectableCategory: jest.Mock;
    getStats: jest.Mock;
  };
  let command: {
    create: jest.Mock;
    update: jest.Mock;
    softDelete: jest.Mock;
    bulkSetBranch: jest.Mock;
    bulkSetNotes: jest.Mock;
    bulkSetCategory: jest.Mock;
  };
  let bus: { publish: jest.Mock };
  let r2: { deleteObject: jest.Mock };
  const relations = { findFor: jest.fn() };
  const suggestFor = jest.fn();
  let service: InvoicesService;

  beforeEach(() => {
    query = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findColumnOptions: jest.fn(),
      findItems: jest.fn().mockResolvedValue([]),
      findAmounts: jest.fn().mockResolvedValue({ effectiveAmount: 70 }),
      findExistingBranchIds: jest.fn(),
      findBranches: jest.fn().mockResolvedValue(new Map()),
      findCategories: jest.fn().mockResolvedValue(new Map()),
      isSelectableCategory: jest.fn().mockResolvedValue(true),
      getStats: jest.fn(),
    };
    command = {
      create: jest.fn(),
      update: jest.fn(),
      softDelete: jest.fn(),
      bulkSetBranch: jest.fn(),
      bulkSetNotes: jest.fn(),
      bulkSetCategory: jest.fn(),
    };
    bus = { publish: jest.fn() };
    relations.findFor.mockResolvedValue(new Map());
    suggestFor.mockResolvedValue(new Map());
    r2 = { deleteObject: jest.fn().mockResolvedValue(undefined) };
    service = new InvoicesService(
      query as unknown as InvoiceQueryService,
      command as unknown as InvoiceCommandService,
      r2 as unknown as R2Service,
      { suggestFor } as never,
      { liveStatusBySources: jest.fn().mockResolvedValue(new Map()) } as never,
      bus as never,
      relations as never,
      { list: () => Promise.resolve([{ id: 'p' }]) } as never,
    );
  });

  it.each([
    ['IN', 'c1', false, 'GOODS'],
    ['OUT', 'c1', false, 'REVENUE'],
    ['IN', null, false, null],
    ['IN', 'c1', true, null],
  ])(
    'phân loại theo mục đích: chiều %s, mục %s, quy tắc mặc định %s → %s',
    async (direction, categoryId, isFallback, group) => {
      query.findById.mockResolvedValue({ ...row, direction, categoryId });
      suggestFor.mockResolvedValue(
        new Map([
          [
            'id-1',
            { debit: { code: '1561' }, credit: { code: '5113' }, isFallback },
          ],
        ]),
      );
      expect((await service.findOne('id-1')).data.categoryGroup).toBe(group);
    },
  );

  it('trả danh sách mục đích', async () => {
    expect((await service.findPurposes()).data).toEqual([{ id: 'p' }]);
  });

  it('wraps a response DTO in the message/data envelope without isDeleted', async () => {
    query.findById.mockResolvedValue(row);

    const result = await service.findOne('id-1');

    expect(result.data.id).toBe('id-1');
    expect(result.message).toBe(INVOICE_MESSAGES.FETCHED);
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('throws NotFound when the row is missing or soft-deleted', async () => {
    query.findById.mockResolvedValue(null);

    await expect(service.findOne('missing')).rejects.toThrow(
      new NotFoundException(INVOICE_MESSAGES.NOT_FOUND),
    );
  });

  it('maps paginated items to response DTOs with pagination', async () => {
    query.findAll.mockResolvedValue({
      items: [row],
      total: 41,
      page: 1,
      pageSize: 20,
    });

    const result = await service.findAll({} as QueryInvoiceDto);

    expect(result.pagination).toMatchObject({
      total: 41,
      totalPages: 3,
      next: 2,
      previous: null,
    });
    expect(result.items[0]).not.toHaveProperty('isDeleted');
  });

  it('passes summaries through with the page', async () => {
    query.findAll.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      summaries: { amount: 9 },
    });

    const result = await service.findAll({} as QueryInvoiceDto);

    expect(result.summaries).toEqual({ amount: 9 });
  });

  it('gắn quan hệ hóa đơn và số HĐ đã loại khỏi tổng vào danh sách', async () => {
    const found = {
      relations: [{ role: 'ADJUSTED_BY' }],
    };
    relations.findFor.mockResolvedValue(new Map([['id-1', found]]));
    query.findAll.mockResolvedValue({
      items: [
        {
          ...row,
          taxInvoiceStatus: 4,
          preVatAmount: '90',
          discountAmount: '10',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      excluded: { count: 1, totalAmount: 99 },
    });

    const result = await service.findAll({} as QueryInvoiceDto);

    expect(result.items[0]).toMatchObject({
      ...found,
      grossAmount: 100,
      isCounted: false,
    });
    expect(result.extraData).toEqual({
      excludedInvoices: { count: 1, totalAmount: 99 },
    });
  });

  it('delegates column options to the query service', async () => {
    query.findColumnOptions.mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        pageSize: 20,
        total: 0,
        totalPages: 1,
        next: null,
        previous: null,
      },
    });

    await service.findColumnOptions('code', undefined, 1, 20, undefined);

    expect(query.findColumnOptions).toHaveBeenCalledWith(
      'code',
      undefined,
      1,
      20,
      undefined,
      undefined,
    );
  });

  it('creates and returns the envelope with a response DTO', async () => {
    command.create.mockResolvedValue(row);

    const result = await service.create({} as CreateInvoiceDto);

    expect(result.data.id).toBe('id-1');
    expect(result.message).toBe(INVOICE_MESSAGES.CREATED);
  });

  it('soft-deletes a DRAFT row, removes its XML from R2 and returns the envelope', async () => {
    const withXml = { ...row, xmlFileKey: 'xml/id-1.xml' } as Invoice;
    query.findById.mockResolvedValue(withXml);
    command.softDelete.mockResolvedValue({ ...withXml, isDeleted: true });

    const result = await service.remove('id-1');

    expect(command.softDelete).toHaveBeenCalledWith(withXml);
    expect(r2.deleteObject).toHaveBeenCalledWith('xml/id-1.xml');
    expect(result.data.id).toBe('id-1');
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('rejects deleting a non-DRAFT invoice (v1 rule)', async () => {
    query.findById.mockResolvedValue({ ...row, status: 'POSTED' } as Invoice);

    await expect(service.remove('id-1')).rejects.toThrow(
      new BadRequestException(INVOICE_MESSAGES.DELETE_NOT_DRAFT),
    );
    expect(command.softDelete).not.toHaveBeenCalled();
  });

  it('still succeeds when the R2 cleanup fails', async () => {
    query.findById.mockResolvedValue({
      ...row,
      xmlFileKey: 'xml/id-1.xml',
    } as Invoice);
    command.softDelete.mockResolvedValue({ ...row, isDeleted: true });
    r2.deleteObject.mockRejectedValue(new Error('r2 down'));

    const result = await service.remove('id-1');

    expect(result.data.id).toBe('id-1');
  });
  it('rejects a branch that does not exist or is inactive', async () => {
    query.findExistingBranchIds.mockResolvedValue([]);

    await expect(
      service.create({ branchIds: ['b1'] } as unknown as CreateInvoiceDto),
    ).rejects.toThrow(
      new BadRequestException(INVOICE_MESSAGES.BRANCH_NOT_FOUND),
    );
    expect(command.create).not.toHaveBeenCalled();
  });

  it('passes the logged-in user to create', async () => {
    command.create.mockResolvedValue(row);

    await service.create({} as CreateInvoiceDto, 'user-1');

    expect(command.create).toHaveBeenCalledWith({}, 'user-1');
  });

  it('returns the bulk result with the bulk message', async () => {
    query.findExistingBranchIds.mockResolvedValue(['b1']);
    command.bulkSetBranch.mockResolvedValue({
      updated: 1,
      ids: ['a'],
      skipped: [],
    });

    const result = await service.bulkSetBranch(['a'], ['b1']);

    expect(result).toEqual({
      message: INVOICE_MESSAGES.BULK_UPDATED,
      data: { updated: 1, ids: ['a'], skipped: [] },
    });
  });

  describe('phân loại', () => {
    it('gán hàng loạt rồi báo các hóa đơn đã đổi', async () => {
      command.bulkSetCategory.mockResolvedValue({ updated: 1, ids: ['id-1'] });

      await service.bulkSetCategory(['id-1', 'gone'], 'cat-1');

      expect(command.bulkSetCategory).toHaveBeenCalledWith(
        ['id-1', 'gone'],
        'cat-1',
      );
      expect(bus.publish).toHaveBeenCalledWith([
        {
          type: 'DOCUMENT_CHANGED',
          scope: 'INVOICE',
          ids: ['id-1'],
          actorId: null,
        },
      ]);
    });

    it('từ chối danh mục không còn dùng', async () => {
      query.isSelectableCategory.mockResolvedValue(false);

      await expect(service.bulkSetCategory(['id-1'], 'x')).rejects.toThrow(
        INVOICE_MESSAGES.CATEGORY_NOT_FOUND,
      );
      expect(command.bulkSetCategory).not.toHaveBeenCalled();
    });

    it('bỏ phân loại thì không cần kiểm danh mục', async () => {
      command.bulkSetCategory.mockResolvedValue({ updated: 1, ids: ['id-1'] });

      await service.bulkSetCategory(['id-1'], null);

      expect(query.isSelectableCategory).not.toHaveBeenCalled();
    });
  });
});
