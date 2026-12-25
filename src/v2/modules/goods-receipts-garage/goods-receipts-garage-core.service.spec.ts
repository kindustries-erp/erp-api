import { NotFoundException } from '@nestjs/common';

import { internalFlowMeta } from '@/v2/core/flows/base';

import { GarageGoodsReceipt } from './entities/garage-goods-receipt.entity';
import { CreateGarageGoodsReceiptDto } from './dto/create-garage-goods-receipt.dto';
import { QueryGarageGoodsReceiptDto } from './dto/query-garage-goods-receipt.dto';
import { GarageGoodsReceiptCommandService } from './services/garage-goods-receipt-command.service';
import { GarageGoodsReceiptQueryService } from './services/garage-goods-receipt-query.service';
import { GarageGoodsReceiptsCoreService } from './goods-receipts-garage-core.service';

describe('GarageGoodsReceiptsCoreService', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const row = {
    id: 'id-1',
    isDeleted: false,
    createdAt,
    updatedAt: createdAt,
  } as GarageGoodsReceipt;

  let query: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findOrderSummaries: jest.Mock;
    findColumnOptions: jest.Mock;
    findInvoiceStates: jest.Mock;
    fillSupplierNames: jest.Mock;
  };
  let command: { create: jest.Mock; update: jest.Mock; softDelete: jest.Mock };
  let service: GarageGoodsReceiptsCoreService;

  beforeEach(() => {
    query = {
      findAll: jest.fn(),
      findById: jest.fn(),
      fillSupplierNames: jest.fn(),
      findOrderSummaries: jest.fn().mockResolvedValue(new Map()),
      findInvoiceStates: jest.fn().mockResolvedValue(new Map()),
      findColumnOptions: jest.fn(),
    };
    command = { create: jest.fn(), update: jest.fn(), softDelete: jest.fn() };
    service = new GarageGoodsReceiptsCoreService(
      query as unknown as GarageGoodsReceiptQueryService,
      command as unknown as GarageGoodsReceiptCommandService,
    );
  });

  it('wraps a response DTO in the message/data envelope without isDeleted', async () => {
    query.findById.mockResolvedValue(row);

    const result = await service.findOne('id-1');

    expect(result.data.id).toBe('id-1');
    expect(result.message).toEqual(expect.any(String));
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('kèm trạng thái hóa đơn: còn dòng chờ thì cả phiếu chờ', async () => {
    const lines = [{ id: 'l1' }, { id: 'l2' }] as GarageGoodsReceipt['lines'];
    query.findById.mockResolvedValue({ ...row, lines });
    const info = {
      matchedQty: 0,
      noInvoiceQty: 0,
      matchedInvoices: [],
    };
    query.findInvoiceStates.mockResolvedValue(
      new Map([
        [
          'id-1',
          [
            { ...info, lineId: 'l1', invoiceStatus: 'INVOICED' },
            { ...info, lineId: 'l2', invoiceStatus: 'PENDING' },
          ],
        ],
      ]),
    );

    const { data } = await service.findOne('id-1');

    expect(data.invoiceStatus).toBe('PENDING');
    expect(data.lines?.map((l) => l.invoiceStatus)).toEqual([
      'INVOICED',
      'PENDING',
    ]);
  });

  it('throws NotFound when the row is missing or soft-deleted', async () => {
    query.findById.mockResolvedValue(null);

    await expect(service.findOne('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('maps paginated items to response DTOs with totalPages', async () => {
    query.findAll.mockResolvedValue({
      items: [row],
      total: 41,
      page: 1,
      pageSize: 20,
    });

    const result = await service.findAll({} as QueryGarageGoodsReceiptDto);

    expect(result.pagination).toMatchObject({
      total: 41,
      totalPages: 3,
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

    const result = await service.findAll({} as QueryGarageGoodsReceiptDto);

    expect(result.summaries).toEqual({ amount: 9 });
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
    );
  });

  it('creates and returns the envelope with a response DTO', async () => {
    command.create.mockResolvedValue(row);

    const result = await service.create({} as CreateGarageGoodsReceiptDto);

    expect(result.data.id).toBe('id-1');
    expect(result.message).toEqual(expect.any(String));
  });

  it('soft-deletes an existing row and returns the envelope', async () => {
    query.findById.mockResolvedValue(row);
    command.softDelete.mockResolvedValue({ ...row, isDeleted: true });

    const result = await service.remove('id-1');

    expect(command.softDelete).toHaveBeenCalledWith(row);
    expect(result.data.id).toBe('id-1');
    expect(result.data).not.toHaveProperty('isDeleted');
  });

  it('findOne trả kèm số đơn và tổng tiền đơn mua nguồn', async () => {
    query.findById.mockResolvedValue({
      ...row,
      garageProcurementOrderId: 'po-1',
    } as GarageGoodsReceipt);
    query.findOrderSummaries.mockResolvedValue(
      new Map([['po-1', { orderNo: 'GDMH-1', totalAmount: 500 }]]),
    );

    const result = await service.findOne('id-1');

    expect(result.data).toMatchObject({
      garageProcurementOrderNo: 'GDMH-1',
      orderTotalAmount: 500,
    });
  });

  it('lệnh ghi dựng response bằng manager của transaction, kèm khả năng hoàn nhập', async () => {
    const manager = { tx: true } as never;
    const findReverseBlockedReason = jest.fn().mockResolvedValue(null);
    const posted = { ...row, status: 'POSTED' } as GarageGoodsReceipt;
    const post = jest.fn(
      (_id: string, c: { present: (...a: unknown[]) => Promise<unknown> }) =>
        c.present(manager, posted),
    );
    Object.assign(query, { findReverseBlockedReason });
    Object.assign(command, { post });

    const out = await service.post('id-1', internalFlowMeta('u1'));

    expect(out).toMatchObject({ id: 'id-1', reversible: true });
    expect(query.findOrderSummaries).toHaveBeenCalledWith([''], manager);
    expect(findReverseBlockedReason).toHaveBeenCalledWith(posted, manager);
  });
});
