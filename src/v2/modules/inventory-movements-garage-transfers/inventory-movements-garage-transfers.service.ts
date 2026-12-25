import { Injectable } from '@nestjs/common';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { StockVoucherActor } from '@/v2/core/flows/inventory-movements';
import {
  QueryStockVoucherDto,
  toVoucherSummaryResponse,
} from '@/v2/core/flows/inventory-movements';
import { toVoucherResponse } from '@/v2/core/flows/inventory-movements';
import {
  CreateInventoryMovementsGarageTransferDto,
  type GarageTransferListItemResponseDto,
  type GarageTransferResponseDto,
  UpdateInventoryMovementsGarageTransferDto,
} from './dto/inventory-movements-garage-transfer.dto';
import type { InventoryMovementsGarageTransfer } from './entities/inventory-movements-garage-transfer.entity';
import { InventoryMovementsGarageTransferCommandService } from './services/inventory-movements-garage-transfer-command.service';
import { InventoryMovementsGarageTransferQueryService } from './services/inventory-movements-garage-transfer-query.service';

const toSummary = (
  transfer: InventoryMovementsGarageTransfer,
): GarageTransferListItemResponseDto => ({
  ...toVoucherSummaryResponse({
    ...transfer,
    partnerName: transfer.routeLabel,
  }),
  toBranchId: transfer.toBranchId,
  fromWarehouseId: transfer.fromWarehouseId,
  toWarehouseId: transfer.toWarehouseId,
  crossBranch: transfer.branchId !== transfer.toBranchId,
  sentAt: transfer.sentAt ?? null,
  receivedAt: transfer.receivedAt ?? null,
});

/** Facade phiếu điều chuyển kho Garage: ghép đọc và ghi, trả về DTO phản hồi (không trả entity). */
@Injectable()
export class InventoryMovementsGarageTransfersService {
  constructor(
    private readonly query: InventoryMovementsGarageTransferQueryService,
    private readonly command: InventoryMovementsGarageTransferCommandService,
    private readonly bus: FlowEventBus,
  ) {}

  /** Sau commit: báo hạch toán dựng hoặc gỡ bút toán của phiếu. */
  private changed(id: string, actor: StockVoucherActor): Promise<void> {
    return this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'STOCK',
        ids: [id],
        actorId: actor.id ?? null,
      },
    ]);
  }

  async list(params: QueryStockVoucherDto) {
    const { items, pagination } = await this.query.findAll(params);
    return { items: items.map(toSummary), pagination };
  }

  nextVoucherNo(voucherDate?: string) {
    return this.query.nextVoucherNo(voucherDate);
  }

  async findOne(id: string): Promise<GarageTransferResponseDto> {
    const { header, lines } = await this.query.findOne(id);
    return {
      ...toSummary(header),
      lines: toVoucherResponse(header, lines).lines,
    };
  }

  async create(
    actor: StockVoucherActor,
    dto: CreateInventoryMovementsGarageTransferDto,
  ) {
    const voucherNo =
      dto.voucherNo?.trim() ||
      (await this.query.nextVoucherNo(dto.voucherDate));
    const saved = await this.command.createDraft(actor, { ...dto, voucherNo });
    return {
      message: 'Tạo phiếu điều chuyển kho thành công',
      data: await this.findOne(saved.id),
    };
  }

  async update(id: string, dto: UpdateInventoryMovementsGarageTransferDto) {
    await this.command.updateDraft(id, dto);
    return {
      message: 'Cập nhật phiếu điều chuyển kho thành công',
      data: await this.findOne(id),
    };
  }

  /** Bên gửi giao hàng đi chi nhánh khác: chưa có bút toán, hàng nằm ở kho Hàng đang chuyển. */
  async send(id: string, actor: StockVoucherActor) {
    await this.command.transition(id, 'send', actor);
    return {
      message: 'Đã gửi hàng, chờ chi nhánh nhận xác nhận',
      data: await this.findOne(id),
    };
  }

  /** Ghi sổ phiếu trong chi nhánh, hoặc chi nhánh nhận xác nhận đã nhận hàng. */
  async post(id: string, actor: StockVoucherActor) {
    await this.command.transition(id, 'post', actor);
    await this.changed(id, actor);
    return {
      message: 'Ghi sổ phiếu điều chuyển kho thành công',
      data: await this.findOne(id),
    };
  }

  async cancel(id: string, actor: StockVoucherActor, reason?: string | null) {
    await this.command.transition(id, 'cancel', actor, reason ?? null);
    await this.changed(id, actor);
    return {
      message: 'Hủy phiếu điều chuyển kho thành công',
      data: await this.findOne(id),
    };
  }

  async remove(id: string) {
    await this.command.softDelete(id);
    return { message: 'Xóa phiếu điều chuyển kho thành công' };
  }
}
