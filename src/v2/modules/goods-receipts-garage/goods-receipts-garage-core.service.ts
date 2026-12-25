import { toPaginatedResult } from '@/common/utils/paginated-result';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { FlowCommandMeta } from '@/v2/core/flows/base';
import type { ReceiptCommand } from '@/v2/modules/procurement-process-garage/services/garage-procurement-process.service';

import type { GarageGoodsReceiptResponseDto } from './dto/garage-goods-receipt-response.dto';
import { GarageGoodsReceipt } from './entities/garage-goods-receipt.entity';
import { CreateGarageGoodsReceiptDto } from './dto/create-garage-goods-receipt.dto';
import { QueryGarageGoodsReceiptDto } from './dto/query-garage-goods-receipt.dto';
import { UpdateGarageGoodsReceiptDto } from './dto/update-garage-goods-receipt.dto';
import {
  toGarageGoodsReceiptResponse,
  withInvoiceStates,
} from './helpers/garage-goods-receipt.mapper';
import { GarageGoodsReceiptCommandService } from './services/garage-goods-receipt-command.service';
import { GarageGoodsReceiptQueryService } from './services/garage-goods-receipt-query.service';

/** Facade của module: điều phối query/command và luôn trả response DTO, không lộ entity. */
@Injectable()
export class GarageGoodsReceiptsCoreService {
  constructor(
    private readonly query: GarageGoodsReceiptQueryService,
    private readonly command: GarageGoodsReceiptCommandService,
  ) {}

  async findAll(dto: QueryGarageGoodsReceiptDto) {
    const page = await this.query.findAll(dto);
    await this.query.fillSupplierNames(page.items);
    const orders = await this.query.findOrderSummaries(
      page.items.map((item) => item.garageProcurementOrderId ?? ''),
    );
    const states = await this.query.findInvoiceStates(
      page.items.map((item) => item.id),
    );
    return toPaginatedResult(
      page.items.map((item) =>
        withInvoiceStates(
          toGarageGoodsReceiptResponse(
            item,
            orders.get(item.garageProcurementOrderId ?? ''),
          ),
          states.get(item.id),
        ),
      ),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
    );
  }

  async getNextCode(date?: string) {
    const nextCode = await this.command.generateDailyReceiptNo(date);
    return { nextCode };
  }

  async findOne(id: string) {
    const entity = await this.requireById(id);
    return {
      message: 'Lấy thông tin thành công',
      data: await this.toResponse(entity),
    };
  }

  async create(dto: CreateGarageGoodsReceiptDto) {
    const entity = await this.command.create(dto);
    return {
      message: 'Tạo thành công',
      data: await this.toResponse(entity),
    };
  }

  async update(id: string, dto: UpdateGarageGoodsReceiptDto) {
    const entity = await this.requireById(id);
    const saved = await this.command.update(entity, dto);
    return {
      message: 'Cập nhật thành công',
      data: await this.toResponse(saved),
    };
  }

  /** Tạo phiếu và ghi sổ nhập kho trong một bước (một transaction). */
  createAndPost(dto: CreateGarageGoodsReceiptDto, meta: FlowCommandMeta) {
    return this.command.saveAndPost(null, dto, this.commandOf(meta));
  }

  /** Cập nhật phiếu nháp và ghi sổ nhập kho trong một bước. */
  updateAndPost(
    id: string,
    dto: UpdateGarageGoodsReceiptDto,
    meta: FlowCommandMeta,
  ) {
    return this.command.saveAndPost(id, dto, this.commandOf(meta));
  }

  post(id: string, meta: FlowCommandMeta) {
    return this.command.post(id, this.commandOf(meta));
  }

  cancel(id: string, meta: FlowCommandMeta) {
    return this.command.cancel(id, this.commandOf(meta));
  }

  async remove(id: string) {
    const entity = await this.requireById(id);
    const saved = await this.command.softDelete(entity);
    return {
      message: 'Xóa thành công',
      data: await this.toResponse(saved),
    };
  }

  private commandOf(
    meta: FlowCommandMeta,
  ): ReceiptCommand<GarageGoodsReceiptResponseDto> {
    return {
      meta,
      present: (manager, receipt) => this.toResponse(receipt, manager),
    };
  }

  /**
   * Response của một phiếu kèm số đơn và tổng tiền đơn mua nguồn.
   * Trong lệnh ghi phải truyền `manager` của transaction để thấy dữ liệu chưa commit.
   */
  private async toResponse(
    entity: GarageGoodsReceipt,
    manager?: EntityManager,
  ): Promise<GarageGoodsReceiptResponseDto> {
    await this.query.fillSupplierNames([entity], manager);
    const orders = await this.query.findOrderSummaries(
      [entity.garageProcurementOrderId ?? ''],
      manager,
    );
    const states = await this.query.findInvoiceStates([entity.id], manager);
    const response = withInvoiceStates(
      toGarageGoodsReceiptResponse(
        entity,
        orders.get(entity.garageProcurementOrderId ?? ''),
      ),
      states.get(entity.id),
    );
    if (entity.status === 'POSTED') {
      const reason = await this.query.findReverseBlockedReason(entity, manager);
      response.reversible = reason === null;
      response.reverseBlockedReason = reason ?? undefined;
    }
    return response;
  }

  private async requireById(id: string): Promise<GarageGoodsReceipt> {
    const entity = await this.query.findById(id);
    if (!entity) {
      throw new NotFoundException(
        `Không tìm thấy GarageGoodsReceipt với id ${id}`,
      );
    }
    return entity;
  }
}
