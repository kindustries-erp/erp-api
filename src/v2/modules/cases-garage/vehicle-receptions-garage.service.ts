import { Injectable, NotFoundException } from '@nestjs/common';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { SaveReceptionChecksDto } from './dto/vehicle-reception-checks.dto';
import {
  CancelVehicleReceptionDto,
  CreateVehicleReceptionDto,
  QueryVehicleReceptionDto,
  UpdateVehicleReceptionDto,
} from './dto/vehicle-reception.dto';
import { VehicleReceptionGarage } from './entities/vehicle-reception.entity';
import { ReceptionStage } from './entities/vehicle-reception.enums';
import {
  toReceptionDetail,
  toReceptionListItem,
} from './helpers/vehicle-reception.mapper';
import { VehicleReceptionCaseService } from './services/vehicle-reception-case.service';
import { VehicleReceptionCommandService } from './services/vehicle-reception-command.service';
import { VehicleReceptionQueryService } from './services/vehicle-reception-query.service';
import { VehicleReceptionWorkflowService } from './services/vehicle-reception-workflow.service';

/** Facade phiếu tiếp nhận xe garage: điều phối query/command/workflow, luôn trả response DTO. */
@Injectable()
export class VehicleReceptionsGarageService {
  constructor(
    private readonly query: VehicleReceptionQueryService,
    private readonly command: VehicleReceptionCommandService,
    private readonly workflow: VehicleReceptionWorkflowService,
    private readonly caseLink: VehicleReceptionCaseService,
  ) {}

  async findAll(dto: QueryVehicleReceptionDto) {
    const page = await this.query.findAll(dto);
    const caseCodes = await this.query.findCaseCodes(
      page.items.map((r) => r.caseId),
    );
    return toPaginatedResult(
      page.items.map((r) =>
        toReceptionListItem(
          r,
          r.caseId ? (caseCodes.get(r.caseId) ?? null) : null,
        ),
      ),
      page.page,
      page.pageSize,
      page.total,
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

  async findOne(id: string) {
    return { message: 'Lấy thông tin thành công', data: await this.detail(id) };
  }

  /** Bản chụp trước khi ghi, cho audit (`req.beforeSnapshot`). */
  snapshot(id: string) {
    return this.detail(id);
  }

  async create(dto: CreateVehicleReceptionDto, actorId?: string) {
    const row = await this.command.create(dto, actorId);
    return {
      message: 'Đã tạo phiếu tiếp nhận',
      data: await this.detail(row.id),
    };
  }

  async update(id: string, dto: UpdateVehicleReceptionDto, actorId?: string) {
    await this.command.update(id, dto, actorId);
    return { message: 'Đã cập nhật', data: await this.detail(id) };
  }

  async saveChecks(
    id: string,
    stage: ReceptionStage,
    dto: SaveReceptionChecksDto,
    actorId?: string,
  ) {
    await this.command.saveChecks(id, stage, dto, actorId);
    return { message: 'Đã lưu kết quả kiểm tra', data: await this.detail(id) };
  }

  async receive(id: string, actorId?: string) {
    await this.workflow.receive(id, actorId);
    return { message: 'Đã nhận xe', data: await this.detail(id) };
  }

  async deliver(id: string, actorId?: string) {
    await this.workflow.deliver(id, actorId);
    return { message: 'Đã giao xe', data: await this.detail(id) };
  }

  async cancel(id: string, dto: CancelVehicleReceptionDto, actorId?: string) {
    await this.workflow.cancel(id, dto, actorId);
    return { message: 'Đã hủy phiếu', data: await this.detail(id) };
  }

  /** Tạo phiếu dịch vụ từ phiếu và gắn vào phiếu; `data` là chi tiết phiếu tiếp nhận sau khi gắn. */
  /** Dữ liệu điền sẵn cho form tạo phiếu dịch vụ từ phiếu (chưa ghi gì). */
  async caseDraft(id: string) {
    return {
      message: 'Lấy dữ liệu thành công',
      data: await this.caseLink.draft(id),
    };
  }

  async createCase(
    id: string,
    branchId: string | undefined,
    dto: CreateCaseDto,
    actorId?: string,
  ) {
    const created = await this.caseLink.createCase(id, branchId, dto, actorId);
    return {
      message: `Đã tạo phiếu dịch vụ ${created.caseCode}`,
      data: await this.detail(id),
    };
  }

  async remove(id: string, actorId?: string) {
    await this.workflow.remove(id, actorId);
    return { message: 'Đã xóa phiếu' };
  }

  private async detail(id: string) {
    const row = await this.requireById(id);
    const [checks, photos, caseCodes] = await Promise.all([
      this.query.findChecks(id),
      this.query.findPhotos(id),
      this.query.findCaseCodes([row.caseId]),
    ]);
    const files = await this.query.findFileMeta(photos.map((p) => p.fileId));
    return toReceptionDetail(
      row,
      row.caseId ? (caseCodes.get(row.caseId) ?? null) : null,
      checks,
      photos,
      files,
    );
  }

  private async requireById(id: string): Promise<VehicleReceptionGarage> {
    const row = await this.query.findById(id);
    if (!row) throw new NotFoundException('Không tìm thấy phiếu tiếp nhận');
    return row;
  }
}
