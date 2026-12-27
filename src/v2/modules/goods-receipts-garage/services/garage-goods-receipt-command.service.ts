import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { nextDocumentNo } from '@/common/numbering/document-numbering';
import { saveWithTypedNo } from '@/common/numbering/document-no-conflict';
import { GarageGoodsReceipt } from '../entities/garage-goods-receipt.entity';
import { GarageGoodsReceiptLine } from '../entities/garage-goods-receipt-line.entity';
import { CreateGarageGoodsReceiptDto } from '../dto/create-garage-goods-receipt.dto';
import { UpdateGarageGoodsReceiptDto } from '../dto/update-garage-goods-receipt.dto';
import { toGarageGoodsReceiptEntityFields } from '../helpers/garage-goods-receipt.mapper';
import {
  assertOrderUnchanged,
  loadOrderForNewReceipt,
  receiptFieldsFromOrder,
  stripOrderOwnedFields,
} from '../helpers/garage-receipt-order.helper';
import { draftReceiptSupplier } from '../helpers/garage-receipt-supplier.helper';
import { runInOptionalTransaction } from '@/v2/core/platform/base/helpers/run-in-optional-transaction.util';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import { assertSelectableWarehouse } from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import { fillGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import { BaseVoucherEngineService } from '@/v2/core/data/goods-receipts/services/base-voucher-engine.service';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { GarageLineItemResolver } from '@/v2/modules/items-garage/services/garage-line-item-resolver.service';
import type { FlowResult } from '@/v2/core/flows/base';
import {
  GarageProcurementProcessService,
  type ReceiptCommand,
} from '@/v2/modules/procurement-process-garage/services/garage-procurement-process.service';

@Injectable()
export class GarageGoodsReceiptCommandService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(GarageGoodsReceipt)
    private readonly repo: Repository<GarageGoodsReceipt>,
    private readonly voucherEngine: BaseVoucherEngineService,
    private readonly flow: GarageProcurementProcessService,
    private readonly itemResolver: GarageLineItemResolver,
  ) {}

  /** Số dự kiến để hiện trên form; số thật cấp lúc lưu trong `create`. */
  async generateDailyReceiptNo(orderDate?: string): Promise<string> {
    return this.voucherEngine.generateDailyVoucherNo(
      this.repo,
      'receiptNo',
      'GGR',
      orderDate,
    );
  }

  async create(
    dto: CreateGarageGoodsReceiptDto,
    outerManager?: EntityManager,
  ): Promise<GarageGoodsReceipt> {
    this.assertExtraData(dto.extraData, dto.lines);
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (manager) => {
        const receiptRepo = manager.getRepository(GarageGoodsReceipt);
        const lineRepo = manager.getRepository(GarageGoodsReceiptLine);

        const { lines: rawLines = [], ...rawHeader } = dto;
        // Chuẩn hóa mã hàng theo danh mục garage, cùng transaction với việc ghi dòng
        const lines = await this.itemResolver.resolveLines(manager, rawLines);
        // Phiếu gắn đơn mua: NCC, chi nhánh lấy từ đơn, tổng tiền tính từ dòng (không tin client)
        const order = rawHeader.garageProcurementOrderId
          ? await loadOrderForNewReceipt(
              manager,
              rawHeader.garageProcurementOrderId,
            )
          : null;
        const headerDto = order
          ? {
              ...stripOrderOwnedFields(rawHeader),
              ...receiptFieldsFromOrder(order),
              ...(await draftReceiptSupplier(
                manager,
                order,
                rawHeader.supplierId,
              )),
            }
          : rawHeader;
        const entityFields = toGarageGoodsReceiptEntityFields({
          ...(headerDto as typeof rawHeader),
          status: headerDto.status || 'DRAFT',
          paymentStatus: headerDto.paymentStatus || 'UNPAID',
        });

        // Calculate total from lines using core voucher engine
        const lineEntities: GarageGoodsReceiptLine[] = [];
        let lineNo = 1;
        for (const l of lines) {
          const qty = Number(l.qtyReceived || 0);
          const cost = Number(l.unitCost || 0);
          const amount = l.amount !== undefined ? Number(l.amount) : qty * cost;

          const line = lineRepo.create({
            lineNo: lineNo++,
            itemCode: l.itemCode ?? undefined,
            itemName: l.itemName,
            unit: l.unit || 'Cái',
            qtyReceived: String(qty),
            unitCost: String(cost),
            amount: String(amount),
            notes: l.notes ?? undefined,
            procurementOrderLineId: l.procurementOrderLineId ?? null,
            hasInvoice: l.hasInvoice ?? true,
            extraData: l.extraData ?? {},
          });
          lineEntities.push(line);
        }

        const calculatedTotal = this.voucherEngine.sumLineAmounts(lineEntities);

        if (order) {
          entityFields.totalAmount = String(calculatedTotal);
        } else if (dto.totalAmount !== undefined && dto.totalAmount !== null) {
          entityFields.totalAmount = String(dto.totalAmount);
        } else if (lineEntities.length > 0) {
          entityFields.totalAmount = String(calculatedTotal);
        }

        const receipt = receiptRepo.create({
          ...entityFields,
          // Đơn cũ chưa có chi nhánh thì phiếu vẫn vào chi nhánh mặc định của garage.
          ...(await fillGarageBranch(manager, entityFields)),
          isDeleted: false,
          extraData: dto.extraData ?? {},
        });
        await assertSelectableWarehouse(
          manager,
          receipt.branchId,
          receipt.warehouseId,
        );
        const savedReceipt = await this.saveNumbered(
          manager,
          receipt,
          dto.receiptNo?.trim(),
          dto.receiptDate,
        );

        for (const line of lineEntities) {
          line.garageGoodsReceiptId = savedReceipt.id;
          await lineRepo.save(line);
        }

        savedReceipt.lines = lineEntities;
        return savedReceipt;
      },
    );
  }

  /** Cấp số sát lúc lưu để giữ khóa ngắn; người dùng tự gõ số thì dùng số đó. */
  private async saveNumbered(
    manager: EntityManager,
    receipt: GarageGoodsReceipt,
    typedNo: string | undefined,
    receiptDate?: string,
  ): Promise<GarageGoodsReceipt> {
    const receiptRepo = manager.getRepository(GarageGoodsReceipt);
    if (typedNo) {
      receipt.receiptNo = typedNo;
      return saveWithTypedNo('receipt_no', typedNo, () =>
        receiptRepo.save(receipt),
      );
    }
    receipt.receiptNo = await nextDocumentNo(
      manager,
      GarageGoodsReceipt,
      'receiptNo',
      'GGR',
      receiptDate,
    );
    return receiptRepo.save(receipt);
  }

  /**
   * Sửa phiếu nháp. Khóa phiếu (pessimistic_write) rồi mới kiểm trạng thái trên bản đã khóa,
   * để không sửa dòng sau khi một lần post đồng thời đã chuyển phiếu sang POSTED.
   */
  async update(
    entity: GarageGoodsReceipt,
    dto: UpdateGarageGoodsReceiptDto,
    outerManager?: EntityManager,
  ): Promise<GarageGoodsReceipt> {
    this.assertExtraData(dto.extraData, dto.lines);
    return runInOptionalTransaction(
      this.dataSource,
      outerManager,
      async (manager) => {
        const receipt = await this.lockReceipt(manager, entity.id);
        this.voucherEngine.validateVoucherTransition(receipt.status, 'update');

        const receiptRepo = manager.getRepository(GarageGoodsReceipt);
        const lineRepo = manager.getRepository(GarageGoodsReceiptLine);

        const { lines: rawLines, extraData, ...rawHeader } = dto;
        const lines =
          rawLines === undefined
            ? undefined
            : await this.itemResolver.resolveLines(manager, rawLines);
        assertOrderUnchanged(
          receipt.garageProcurementOrderId,
          rawHeader.garageProcurementOrderId,
        );
        // Phiếu đã có đơn: NCC, chi nhánh, tổng tiền do đơn/dòng quyết định, bỏ giá trị client
        let headerDto = receipt.garageProcurementOrderId
          ? stripOrderOwnedFields(rawHeader)
          : rawHeader;
        // Phiếu cũ chưa có đơn được gắn đơn lần đầu: áp NCC, chi nhánh từ đơn
        if (
          !receipt.garageProcurementOrderId &&
          rawHeader.garageProcurementOrderId
        ) {
          const order = await loadOrderForNewReceipt(
            manager,
            rawHeader.garageProcurementOrderId,
          );
          headerDto = {
            ...stripOrderOwnedFields(rawHeader),
            ...receiptFieldsFromOrder(order),
            ...(await draftReceiptSupplier(
              manager,
              order,
              rawHeader.supplierId,
            )),
          } as typeof rawHeader;
        } else if (receipt.garageProcurementOrderId && rawHeader.supplierId) {
          // Đơn chỉ gõ tên nhà cung cấp: nhận nhà cung cấp chọn trên phiếu
          const order = await manager.findOneOrFail(GarageProcurementOrder, {
            where: { id: receipt.garageProcurementOrderId },
          });
          headerDto = {
            ...headerDto,
            ...(await draftReceiptSupplier(
              manager,
              order,
              rawHeader.supplierId,
            )),
          } as typeof rawHeader;
        }
        const hasOrder = Boolean(
          receipt.garageProcurementOrderId ||
          rawHeader.garageProcurementOrderId,
        );
        const entityFields = toGarageGoodsReceiptEntityFields(headerDto);
        const branchChanged =
          entityFields.branchId !== undefined &&
          entityFields.branchId !== receipt.branchId;
        Object.assign(receipt, entityFields);
        // Đổi chi nhánh mà không gửi tên: bỏ tên cũ để lấy lại theo chi nhánh mới.
        if (branchChanged && !entityFields.branchName) {
          receipt.branchName = undefined;
        }
        Object.assign(receipt, await fillGarageBranch(manager, receipt));
        await assertSelectableWarehouse(
          manager,
          receipt.branchId,
          receipt.warehouseId,
        );
        if (extraData !== undefined) {
          receipt.extraData = mergeExtraData(receipt.extraData, extraData);
        }

        if (lines !== undefined) {
          // Xóa các lines cũ và chèn lại
          await lineRepo.delete({ garageGoodsReceiptId: receipt.id });

          const lineEntities: GarageGoodsReceiptLine[] = [];
          let lineNo = 1;

          for (const l of lines) {
            const qty = Number(l.qtyReceived || 0);
            const cost = Number(l.unitCost || 0);
            const amount =
              l.amount !== undefined ? Number(l.amount) : qty * cost;

            const line = lineRepo.create({
              garageGoodsReceiptId: receipt.id,
              lineNo: lineNo++,
              itemCode: l.itemCode ?? undefined,
              itemName: l.itemName,
              unit: l.unit || 'Cái',
              qtyReceived: String(qty),
              unitCost: String(cost),
              amount: String(amount),
              notes: l.notes ?? undefined,
              procurementOrderLineId: l.procurementOrderLineId ?? null,
              hasInvoice: l.hasInvoice ?? true,
              extraData: l.extraData ?? {},
            });
            lineEntities.push(await lineRepo.save(line));
          }

          if (hasOrder || dto.totalAmount === undefined) {
            receipt.totalAmount = String(
              this.voucherEngine.sumLineAmounts(lineEntities),
            );
          }
          receipt.lines = lineEntities;
        }

        return saveWithTypedNo('receipt_no', receipt.receiptNo, () =>
          receiptRepo.save(receipt),
        );
      },
    );
  }

  /** Ghi sổ qua orchestrator: đơn mua, sổ garage_stock_*, thông báo sau commit. */
  post<T>(
    id: string,
    command: ReceiptCommand<T>,
  ): Promise<FlowResult<T | null>> {
    return this.flow.postReceipt(id, command);
  }

  /**
   * Lưu nháp (tạo mới khi `id` null, sửa khi có id) rồi ghi sổ nhập kho trong MỘT transaction.
   * Lỗi ghi sổ (vd. lệch đơn mua) rollback cả phiếu vừa lưu, không để nháp mồ côi.
   */
  saveAndPost<T>(
    id: string | null,
    dto: CreateGarageGoodsReceiptDto | UpdateGarageGoodsReceiptDto,
    command: ReceiptCommand<T>,
  ): Promise<FlowResult<T | null>> {
    const save = (manager: EntityManager) =>
      id
        ? this.update({ id } as GarageGoodsReceipt, dto, manager)
        : this.create(dto as CreateGarageGoodsReceiptDto, manager);
    return this.flow.saveAndPost(save, { id, dto }, command);
  }

  /** Hủy qua orchestrator: đã post thì hoàn số nhận trên đơn và đảo sổ tồn. */
  cancel<T>(
    id: string,
    command: ReceiptCommand<T>,
  ): Promise<FlowResult<T | null>> {
    return this.flow.cancelReceipt(id, command);
  }

  /** Kiểm `extraData` của phiếu và các dòng trước khi mở transaction. */
  private assertExtraData(
    header: Record<string, unknown> | undefined,
    lines: Array<{ extraData?: Record<string, unknown> }> | undefined,
  ): void {
    if (header !== undefined) assertValidExtraData(header);
    lines?.forEach((l) => {
      if (l.extraData !== undefined) assertValidExtraData(l.extraData);
    });
  }

  /** Khóa phiếu để post/cancel không chạy song song trên cùng một phiếu. */
  private async lockReceipt(
    manager: EntityManager,
    id: string,
  ): Promise<GarageGoodsReceipt> {
    const receipt = await manager.findOne(GarageGoodsReceipt, {
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!receipt) throw new NotFoundException('Không tìm thấy phiếu nhập kho');
    return receipt;
  }

  async softDelete(entity: GarageGoodsReceipt): Promise<GarageGoodsReceipt> {
    this.voucherEngine.validateVoucherTransition(entity.status, 'delete');
    entity.isDeleted = true;
    return this.repo.save(entity);
  }
}
