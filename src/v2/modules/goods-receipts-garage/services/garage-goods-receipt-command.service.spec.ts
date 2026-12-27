import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';
import { CreateGarageGoodsReceiptDto } from '../dto/create-garage-goods-receipt.dto';
import { GarageGoodsReceiptCommandService } from './garage-goods-receipt-command.service';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { BaseVoucherEngineService } from '@/v2/core/data/goods-receipts/services/base-voucher-engine.service';

describe('GarageGoodsReceiptCommandService', () => {
  let repo: {
    create: jest.Mock;
    save: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let lineRepo: {
    create: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
    find: jest.Mock;
  };
  let itemResolver: { resolveLines: jest.Mock };
  let flow: {
    postReceipt: jest.Mock;
    cancelReceipt: jest.Mock;
    saveAndPost: jest.Mock;
  };
  let managerQuery: jest.Mock;
  let dataSource: { transaction: jest.Mock };
  let voucherEngine: BaseVoucherEngineService;
  let service: GarageGoodsReceiptCommandService;
  let lockedReceipt: GarageGoodsReceipt | null;
  let order: Partial<GarageProcurementOrder> | null;

  beforeEach(() => {
    repo = {
      create: jest.fn((value: object) => value),
      save: jest.fn((value: object) => Promise.resolve(value)),
      createQueryBuilder: jest.fn(),
    };
    lineRepo = {
      create: jest.fn((value: object) => value),
      save: jest.fn((value: object) => Promise.resolve(value)),
      delete: jest.fn().mockResolvedValue({}),
      find: jest.fn().mockResolvedValue([]),
    };
    itemResolver = {
      resolveLines: jest.fn((_m: unknown, lines: unknown) =>
        Promise.resolve(lines),
      ),
    };
    flow = {
      saveAndPost: jest.fn(
        async (save: (m: unknown) => Promise<{ id: string }>) => {
          const saved = await save({ tx: true });
          return { id: saved.id, status: 'POSTED' };
        },
      ),
      postReceipt: jest.fn(async (id: string) => ({ id, status: 'POSTED' })),
      cancelReceipt: jest.fn(async (id: string) => ({
        id,
        status: 'CANCELLED',
      })),
    };

    lockedReceipt = null;
    order = {
      id: 'po-0',
      status: 'ISSUED',
      fulfillmentStatus: 'NONE',
      supplierId: 'sup-1',
      supplierName: 'NCC theo đơn',
      branchId: 'br-1',
      branchName: 'Chi nhánh đơn',
    };
    managerQuery = jest
      .fn()
      .mockResolvedValue([{ id: 'pq', name: 'Phổ Quang' }]);
    const manager = {
      getRepository: jest.fn((entityClass) => {
        if (entityClass === GarageGoodsReceipt) return repo;
        if (entityClass.name === 'GarageGoodsReceiptLine') return lineRepo;
        return undefined;
      }),
      findOne: jest.fn((entityClass) => {
        if (entityClass === GarageGoodsReceipt) return lockedReceipt;
        if (entityClass === GarageProcurementOrder) return order;
        return null;
      }),
      save: jest.fn((_entityClass, value) => Promise.resolve(value)),
      // Chi nhánh mặc định của garage.
      query: managerQuery,
    };

    dataSource = {
      transaction: jest.fn((callback) => callback(manager)),
    };

    voucherEngine = new BaseVoucherEngineService();

    service = new GarageGoodsReceiptCommandService(
      dataSource as unknown as DataSource,
      repo as unknown as Repository<GarageGoodsReceipt>,
      voucherEngine,
      flow as never,
      itemResolver as never,
    );
  });

  const plain = {
    receiptDate: '2026-11-03T00:00:00.000Z',
    lines: [],
  } as unknown as CreateGarageGoodsReceiptDto;

  it('không gửi số: khóa rồi cấp số kế tiếp trong chính transaction lưu', async () => {
    const query = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ no: 'GGR-20261103-004' }),
    };
    repo.createQueryBuilder.mockReturnValue(query);
    const saved = await service.create(plain);
    expect(saved.receiptNo).toBe('GGR-20261103-005');
    expect(managerQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      ['GGR-20261103-'],
    );
  });

  it('số gõ tay bị trùng: trả 409, không phải lỗi 500', async () => {
    repo.save.mockRejectedValueOnce({
      driverError: {
        code: '23505',
        constraint: 'UQ_garage_goods_receipts_receipt_no',
      },
    });
    await expect(
      service.create({ ...plain, receiptNo: 'GGR-20261103-001' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('đơn mua trống chi nhánh: phiếu nhập lấy chi nhánh mặc định của garage', async () => {
    order = { ...order, branchId: null, branchName: null };
    await service.create({
      garageProcurementOrderId: 'po-0',
      receiptNo: 'GGR-1',
      receiptDate: '2026-11-03T00:00:00.000Z',
      lines: [],
    } as never);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ branchId: 'pq', branchName: 'Phổ Quang' }),
    );
  });

  it('creates an active row from the DTO with lines in transaction', async () => {
    const dto: CreateGarageGoodsReceiptDto = {
      garageProcurementOrderId: 'po-0',
      receiptNo: 'GGR-20261103-001',
      receiptDate: '2026-11-03T00:00:00.000Z',
      supplierName: 'NCC Phụ Tùng',
      branchName: 'Garage 1',
      status: 'DRAFT',
      lines: [
        {
          itemCode: 'BO-THANG',
          itemName: 'Bố thắng đĩa',
          qtyReceived: 2,
          unitCost: 100000,
          amount: 200000,
        },
      ],
    };

    const saved = await service.create(dto);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ isDeleted: false, status: 'DRAFT' }),
    );
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(saved).toMatchObject({ isDeleted: false });
  });

  it('chuẩn hóa mã hàng theo danh mục trước khi dựng dòng phiếu (cùng transaction)', async () => {
    itemResolver.resolveLines.mockResolvedValueOnce([
      {
        itemCode: 'PT-000001',
        itemName: 'Bố thắng đĩa',
        qtyReceived: 1,
        unitCost: 10,
      },
    ]);

    await service.create({
      receiptNo: 'GGR-20261103-002',
      receiptDate: '2026-11-03T00:00:00.000Z',
      lines: [{ itemName: 'Bố thắng đĩa', qtyReceived: 1, unitCost: 10 }],
    } as CreateGarageGoodsReceiptDto);

    expect(itemResolver.resolveLines).toHaveBeenCalledWith(expect.anything(), [
      expect.objectContaining({ itemName: 'Bố thắng đĩa' }),
    ]);
    expect(lineRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ itemCode: 'PT-000001' }),
    );
  });

  it('keeps existing values when update DTO is empty and status is DRAFT', async () => {
    const entity = {
      id: 'id-1',
      status: 'DRAFT',
      isDeleted: false,
    } as GarageGoodsReceipt;

    lockedReceipt = { ...entity } as GarageGoodsReceipt;

    await service.update(entity, {});

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    // Phiếu nháp cũ trống chi nhánh được điền chi nhánh mặc định khi lưu lại.
    expect(repo.save).toHaveBeenCalledWith({
      ...entity,
      branchId: 'pq',
      branchName: 'Phổ Quang',
    });
  });

  it('đổi chi nhánh mà không gửi tên: lấy tên của chi nhánh mới', async () => {
    const entity = {
      id: 'id-1',
      status: 'DRAFT',
      isDeleted: false,
      branchId: 'lvl',
      branchName: 'LVL',
    } as GarageGoodsReceipt;
    lockedReceipt = { ...entity } as GarageGoodsReceipt;

    await service.update(entity, { branchId: 'pq' });

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ branchId: 'pq', branchName: 'Phổ Quang' }),
    );
  });

  it('extraData khi sửa phiếu nháp: merge cấp 1, null xóa key', async () => {
    const entity = {
      id: 'id-1',
      status: 'DRAFT',
      isDeleted: false,
      extraData: { a: 1, b: 2 },
    } as unknown as GarageGoodsReceipt;
    lockedReceipt = { ...entity } as GarageGoodsReceipt;

    await service.update(entity, { extraData: { b: 3, a: null } });

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ extraData: { b: 3 } }),
    );
  });

  it('tạo phiếu không gửi extraData thì lưu {}', async () => {
    const saved = await service.create({
      receiptNo: 'GGR-1',
      receiptDate: '2026-11-03',
      supplierName: 'NCC',
      lines: [{ itemName: 'Bố thắng', qtyReceived: 1, unitCost: 10 }],
    } as never);

    expect(saved.extraData).toEqual({});
  });

  it('từ chối extraData sai định dạng trước khi mở transaction', async () => {
    await expect(
      service.create({
        receiptNo: 'GGR-2',
        receiptDate: '2026-11-03',
        extraData: 'x' as never,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('update kiểm trạng thái trên bản đã khóa (DRAFT trong entity, POSTED trong DB) và không ghi gì', async () => {
    const entity = { id: 'id-1', status: 'DRAFT' } as GarageGoodsReceipt;
    lockedReceipt = { ...entity, status: 'POSTED' } as GarageGoodsReceipt;

    await expect(service.update(entity, {})).rejects.toThrow();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('post và cancel giao cho orchestrator luồng mua garage', async () => {
    const command = { meta: {}, present: jest.fn() } as never;
    await service.post('id-1', command);
    await service.cancel('id-1', command);
    expect(flow.postReceipt).toHaveBeenCalledWith('id-1', command);
    expect(flow.cancelReceipt).toHaveBeenCalledWith('id-1', command);
  });

  it('soft-deletes by flagging isDeleted when status is DRAFT', async () => {
    const entity = {
      id: 'id-1',
      status: 'DRAFT',
      isDeleted: false,
    } as GarageGoodsReceipt;

    await service.softDelete(entity);

    expect(entity.isDeleted).toBe(true);
    expect(repo.save).toHaveBeenCalledWith(entity);
  });

  describe('phiếu gắn đơn mua', () => {
    const lines = [{ itemName: 'Bố thắng', qtyReceived: 2, unitCost: 100 }];

    it('ghi đè NCC, chi nhánh theo đơn và tính tổng tiền từ dòng, bỏ giá trị client', async () => {
      await service.create({
        garageProcurementOrderId: 'po-0',
        receiptNo: 'GGR-1',
        receiptDate: '2026-11-03',
        supplierId: 'sup-khac',
        supplierName: 'NCC tự gõ',
        branchName: 'Chi nhánh tự gõ',
        totalAmount: 999999,
        lines,
      } as never);

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          supplierId: 'sup-1',
          supplierName: 'NCC theo đơn',
          branchId: 'br-1',
          branchName: 'Chi nhánh đơn',
          totalAmount: '200',
        }),
      );
    });

    it.each([
      ['không tồn tại', null],
      ['chưa phát hành', { status: 'APPROVED', fulfillmentStatus: 'NONE' }],
      ['đã nhận đủ', { status: 'ISSUED', fulfillmentStatus: 'FULL' }],
    ])('từ chối đơn mua %s', async (_label, value) => {
      order = value as Partial<GarageProcurementOrder> | null;
      await expect(
        service.create({
          garageProcurementOrderId: 'po-0',
          receiptNo: 'GGR-1',
          receiptDate: '2026-11-03',
          lines,
        } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('sửa phiếu đã có đơn: không đổi được đơn mua', async () => {
      const entity = { id: 'id-1', status: 'DRAFT' } as GarageGoodsReceipt;
      lockedReceipt = {
        ...entity,
        garageProcurementOrderId: 'po-0',
      } as GarageGoodsReceipt;

      await expect(
        service.update(entity, { garageProcurementOrderId: 'po-khac' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('sửa phiếu đã có đơn: bỏ NCC/tổng client gửi, tổng tính lại từ dòng', async () => {
      const entity = { id: 'id-1', status: 'DRAFT' } as GarageGoodsReceipt;
      lockedReceipt = {
        ...entity,
        garageProcurementOrderId: 'po-0',
        supplierName: 'NCC theo đơn',
      } as GarageGoodsReceipt;

      await service.update(entity, {
        supplierName: 'NCC tự gõ',
        totalAmount: 1,
        lines,
      } as never);

      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          supplierName: 'NCC theo đơn',
          totalAmount: '200',
        }),
      );
    });
  });

  describe('saveAndPost', () => {
    const command = { meta: {}, present: jest.fn() } as never;

    it('id null: tạo phiếu bằng manager của orchestrator rồi ghi sổ', async () => {
      const createSpy = jest
        .spyOn(service, 'create')
        .mockResolvedValue({ id: 'new-1' } as GarageGoodsReceipt);
      const out = await service.saveAndPost(
        null,
        { lines: [] } as never,
        command,
      );
      expect(createSpy).toHaveBeenCalledWith({ lines: [] }, { tx: true });
      expect(out).toMatchObject({ id: 'new-1', status: 'POSTED' });
    });

    it('có id: sửa phiếu nháp cùng manager rồi ghi sổ', async () => {
      const updateSpy = jest
        .spyOn(service, 'update')
        .mockResolvedValue({ id: 'r9' } as GarageGoodsReceipt);
      await service.saveAndPost('r9', { remarks: 'x' } as never, command);
      expect(updateSpy).toHaveBeenCalledWith(
        { id: 'r9' },
        { remarks: 'x' },
        { tx: true },
      );
      expect(flow.saveAndPost).toHaveBeenCalledWith(
        expect.any(Function),
        { id: 'r9', dto: { remarks: 'x' } },
        command,
      );
    });
  });
});
