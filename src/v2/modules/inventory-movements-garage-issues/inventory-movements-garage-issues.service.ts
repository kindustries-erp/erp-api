import { BadRequestException, Injectable } from '@nestjs/common';
import { StockVoucherActor } from '@/v2/core/flows/inventory-movements';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import type {
  GarageIssueListResponseDto,
  GarageIssueResponseDto,
} from './dto/inventory-movements-garage-issue-response.dto';
import type { QueryInventoryMovementsGarageIssueDto } from './dto/query-inventory-movements-garage-issue.dto';
import {
  toGarageIssueResponse,
  toGarageIssueSummary,
} from './helpers/garage-issue-source.mapper';
import { CreateInventoryMovementsGarageIssueDto } from './dto/create-inventory-movements-garage-issue.dto';
import { UpdateInventoryMovementsGarageIssueDto } from './dto/update-inventory-movements-garage-issue.dto';
import { GarageCaseIssueWarehouseService } from './services/garage-case-issue-warehouse.service';
import { InventoryMovementsGarageIssueCommandService } from './services/inventory-movements-garage-issue-command.service';
import { InventoryMovementsGarageIssueQueryService } from './services/inventory-movements-garage-issue-query.service';

/** Facade phiếu xuất kho Garage: ghép đọc và ghi, trả về DTO phản hồi (không trả entity). */
@Injectable()
export class InventoryMovementsGarageIssuesService {
  constructor(
    private readonly query: InventoryMovementsGarageIssueQueryService,
    private readonly command: InventoryMovementsGarageIssueCommandService,
    private readonly bus: FlowEventBus,
    private readonly caseWarehouse: GarageCaseIssueWarehouseService,
  ) {}

  /** Phiếu vừa ghi sổ hoặc hủy (đã commit): hạch toán dựng lại bút toán giá vốn của phiếu. */
  private changed(id: string, actor: StockVoucherActor) {
    return this.bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'STOCK',
        ids: [id],
        actorId: actor.id ?? null,
      },
    ]);
  }

  async list(
    params: QueryInventoryMovementsGarageIssueDto,
  ): Promise<GarageIssueListResponseDto> {
    const { items, pagination } = await this.query.findAll(params);
    const codes = await this.query.sourceCodes(items);
    return {
      items: items.map((issue) =>
        toGarageIssueSummary(issue, codes.get(issue.sourceId ?? '') ?? null),
      ),
      pagination,
    };
  }

  nextVoucherNo(voucherDate?: string) {
    return this.query.nextVoucherNo(voucherDate);
  }

  async findOne(id: string): Promise<GarageIssueResponseDto> {
    const { header, lines } = await this.query.findOne(id);
    const codes = await this.query.sourceCodes([header]);
    return toGarageIssueResponse(
      header,
      lines,
      codes.get(header.sourceId ?? '') ?? null,
    );
  }

  async create(
    actor: StockVoucherActor,
    dto: CreateInventoryMovementsGarageIssueDto,
  ) {
    const voucherNo =
      dto.voucherNo?.trim() ||
      (await this.query.nextVoucherNo(dto.voucherDate));
    const saved = await this.command.createDraft(actor, { ...dto, voucherNo });
    return {
      message: 'Tạo phiếu xuất kho thành công',
      data: await this.findOne(saved.id),
    };
  }

  async update(id: string, dto: UpdateInventoryMovementsGarageIssueDto) {
    // Phiếu sinh từ phiếu dịch vụ luôn khớp dòng phụ tùng của phiếu đó: sửa tay sẽ bị lần khớp sau ghi đè.
    await this.assertManual(id);
    await this.command.updateDraft(id, dto);
    return {
      message: 'Cập nhật phiếu xuất kho thành công',
      data: await this.findOne(id),
    };
  }

  /** Đổi kho lấy hàng của phiếu sinh từ phiếu dịch vụ; phiếu đã ghi sổ được thay bằng phiếu mới. */
  async changeWarehouse(
    id: string,
    warehouseId: string | null,
    actor: StockVoucherActor,
  ) {
    const currentId = await this.caseWarehouse.change(
      id,
      warehouseId,
      actor.id,
    );
    return {
      message: 'Đổi kho lấy hàng thành công',
      data: await this.findOne(currentId),
    };
  }

  async post(id: string, actor: StockVoucherActor) {
    await this.command.transition(id, 'post', actor);
    await this.changed(id, actor);
    return {
      message: 'Ghi sổ phiếu xuất kho thành công',
      data: await this.findOne(id),
    };
  }

  async cancel(id: string, actor: StockVoucherActor, reason?: string | null) {
    await this.assertManual(id);
    await this.command.transition(id, 'cancel', actor, reason ?? null);
    await this.changed(id, actor);
    return {
      message: 'Hủy phiếu xuất kho thành công',
      data: await this.findOne(id),
    };
  }

  async remove(id: string) {
    await this.assertManual(id);
    await this.command.softDelete(id);
    return { message: 'Xóa phiếu xuất kho thành công' };
  }

  /**
   * Phiếu sinh từ phiếu dịch vụ luôn khớp phụ tùng của phiếu đó: sửa, hủy hay xóa tay sẽ bị lần khớp sau
   * tạo lại và trừ kho lần nữa. Muốn đổi thì sửa phụ tùng hoặc hủy phiếu dịch vụ. Ghi sổ tay vẫn được.
   */
  private async assertManual(id: string): Promise<void> {
    const { header } = await this.query.findOne(id);
    if (header.sourceId) {
      throw new BadRequestException(
        'Phiếu xuất sinh từ phiếu dịch vụ: hãy sửa phụ tùng hoặc hủy ở phiếu dịch vụ.',
      );
    }
  }
}
