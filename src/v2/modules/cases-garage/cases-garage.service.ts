import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  CaseMutationResponse,
  CaseResponse,
} from './dto/case-response.types';
import type { CaseServiceLineDto } from './dto/case-service-line.dto';
import type { CreateCaseDto, UpdateCaseDto } from './dto/case-write.dto';
import type { UpdateCaseConfigDto } from './dto/case-config-write.dto';
import { splitCaseUpdate } from './helpers/case-update.split';
import {
  CaseConfigChange,
  CaseConfigCommandService,
} from './services/case-config-command.service';
import { CaseGarage } from './entities/case-garage.entity';
import {
  isOjCaseInput,
  nextGarageCaseCode,
} from './helpers/garage-case-code.helper';
import type { CaseStatus } from './entities/case-garage.enums';
import { toCaseResponse } from './helpers/case-response.mapper';
import { CaseCommandService } from './services/case-command.service';
import { CaseIntakeService } from './services/case-intake.service';
import { CaseLineCommandService } from './services/case-line-command.service';
import { CaseProgressCommandService } from './services/case-progress-command.service';
import { CaseRevertService } from './services/case-revert.service';
import type { UpdateCaseProgressDto } from './dto/case-progress.dto';

/** Nhận ảnh chụp trước và sau của field ERP để ghi nhật ký. */
export type CaseConfigAudit = (change: CaseConfigChange) => void;

const wrap = (message: string, c: CaseGarage): CaseMutationResponse => ({
  message,
  data: toCaseResponse(c),
});

/** Facade ghi vụ việc v2: luôn trả response DTO, không lộ entity. Đọc nằm ở các query service. */
@Injectable()
export class CasesGarageService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly commands: CaseCommandService,
    private readonly lineCommands: CaseLineCommandService,
    private readonly reverts: CaseRevertService,
    private readonly progress: CaseProgressCommandService,
    private readonly config: CaseConfigCommandService,
    private readonly intake: CaseIntakeService,
  ) {}

  /** Xem trước mã kế tiếp (chưa giữ số): GR-PDVYYMM-XXXX, xe ngoài OJ là OJ-PDVYYMM-XXXX. */
  async nextCode(
    input: { classification?: string; categoryId?: string } = {},
  ): Promise<{ caseCode: string }> {
    const caseCode = await this.dataSource.transaction(async (m) =>
      nextGarageCaseCode(m, await isOjCaseInput(m, input)),
    );
    return { caseCode };
  }

  async create(
    branch: string | undefined,
    dto: CreateCaseDto,
    actorId: string,
  ) {
    const out = await this.intake.createOrPromote(branch, dto, actorId);
    if (!out.promoted) return wrap('Đã tạo vụ việc', out.case);
    // Xe đang ở Tiếp nhận trên bảng xưởng: dùng lại phiếu đó (giữ mã), không tạo phiếu thứ hai.
    return {
      ...wrap(
        `Đã chuyển phiếu ${out.case.caseCode} từ Tiếp nhận sang Báo giá`,
        out.case,
      ),
      promoted: true,
    };
  }

  /** Field ERP và field header ghi trong cùng một transaction; sổ nợ gọi sau commit. */
  async update(
    branch: string | undefined,
    id: string,
    dto: UpdateCaseDto,
    audit?: CaseConfigAudit,
  ) {
    const { config, rest } = splitCaseUpdate(dto);
    if (!config) {
      return wrap(
        'Đã cập nhật vụ việc',
        await this.commands.update(branch, id, dto),
      );
    }
    const { saved, change } = await this.dataSource.transaction(async (m) => {
      const current = await this.commands.findOwned(m, branch, id, true);
      const applied = await this.config.applyInTransaction(m, current, config);
      return {
        change: applied,
        // Luồng header đọc lại phiếu nên thấy snapshot, sửa đè vừa ghi.
        saved: rest
          ? await this.commands.update(branch, id, rest, m)
          : await this.commands.reload(m, id),
      };
    });
    await this.config.afterCommit(id, change);
    audit?.(change);
    return wrap('Đã cập nhật vụ việc', saved);
  }

  async updateConfig(
    branch: string | undefined,
    id: string,
    dto: UpdateCaseConfigDto,
    audit?: CaseConfigAudit,
  ) {
    const change = await this.config.updateConfig(branch, id, dto);
    audit?.(change);
    return wrap(
      'Đã cập nhật cấu hình vụ việc',
      await this.commands.reload(this.dataSource.manager, id),
    );
  }

  async updateStatus(
    branch: string | undefined,
    id: string,
    status: CaseStatus,
    actorId = '',
    completionNote?: string | null,
  ) {
    return wrap(
      'Đã đổi trạng thái',
      await this.commands.updateStatus(
        branch,
        id,
        status,
        actorId,
        undefined,
        completionNote,
      ),
    );
  }

  async remove(
    branch: string | undefined,
    id: string,
  ): Promise<{ message: string }> {
    await this.commands.softDelete(branch, id);
    return { message: 'Đã xóa vụ việc' };
  }

  async addLine(
    branch: string | undefined,
    id: string,
    dto: CaseServiceLineDto,
  ) {
    return wrap(
      'Đã thêm hạng mục',
      await this.lineCommands.add(branch, id, dto),
    );
  }

  async replaceLine(
    branch: string | undefined,
    id: string,
    lineId: string,
    dto: CaseServiceLineDto,
  ) {
    return wrap(
      'Đã cập nhật hạng mục',
      await this.lineCommands.replace(branch, id, lineId, dto),
    );
  }

  async removeLine(branch: string | undefined, id: string, lineId: string) {
    return wrap(
      'Đã xóa hạng mục',
      await this.lineCommands.remove(branch, id, lineId),
    );
  }

  async updateProgress(
    branch: string | undefined,
    id: string,
    dto: UpdateCaseProgressDto,
    actorId: string,
  ) {
    return wrap(
      'Đã cập nhật tiến độ',
      await this.progress.update(branch, id, dto, actorId),
    );
  }

  async revertCase(
    branch: string | undefined,
    id: string,
    fields?: string[],
    actorId = '',
  ) {
    return wrap(
      'Đã về giá trị KGara',
      await this.reverts.revertCase(branch, id, fields, actorId),
    );
  }

  async revertLine(
    branch: string | undefined,
    id: string,
    lineId: string,
    fields?: string[],
  ) {
    return wrap(
      'Đã về giá trị KGara',
      await this.reverts.revertLine(branch, id, lineId, fields),
    );
  }

  async updatePartsCost(
    branch: string | undefined,
    id: string,
    lineId: string,
    partsCost: number,
  ) {
    return wrap(
      'Đã cập nhật giá vốn phụ tùng',
      await this.lineCommands.updatePartsCost(branch, id, lineId, partsCost),
    );
  }
}

export type { CaseResponse };
