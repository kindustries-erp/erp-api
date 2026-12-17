import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { CaseStatus } from '@/v2/modules/cases-garage/entities/case-garage.enums';
import { trackCaseOnWorkshopBoard } from '@/v2/modules/cases-garage/helpers/case-workshop-board.helper';
import { CaseCommandService } from '@/v2/modules/cases-garage/services/case-command.service';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import { assertCanCreateCase } from '../helpers/reception-case-link.rules';
import {
  receptionExtraData,
  toCreateCaseFromReception,
} from '../helpers/reception-to-case.mapper';
import { lockReception } from './vehicle-reception-command.service';

/**
 * Phiếu dịch vụ (RO, `cases_garage`) từ phiếu tiếp nhận:
 * - `draft`: dữ liệu điền sẵn cho form tạo RO (chưa ghi gì).
 * - `createCase`: tạo RO từ dữ liệu người dùng đã chỉnh trên form và gắn `case_id`, trong một transaction:
 *   khóa phiếu, kiểm trạng thái và chưa gắn RO, tạo RO qua `CaseCommandService` (cùng transaction,
 *   lỗi thì rollback cả hai), rồi gắn RO vào phiếu. `extraData.reception` luôn do server ghi.
 *   RO tạo từ phiếu tiếp nhận vào thẳng Báo giá (`QUOTED`) và lên bảng tiến độ xưởng: thẻ tiếp nhận
 *   ở cột Tiếp nhận biến mất, xe hiện ở cột Báo giá.
 */
@Injectable()
export class VehicleReceptionCaseService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
  ) {}

  async draft(id: string): Promise<CreateCaseDto> {
    const header = await this.dataSource.manager.findOne(
      VehicleReceptionGarage,
      { where: { id, isDeleted: false } },
    );
    if (!header) throw new NotFoundException('Không tìm thấy phiếu tiếp nhận');
    assertCanCreateCase(header);
    return toCreateCaseFromReception(header);
  }

  createCase(
    id: string,
    branchId: string | undefined,
    dto: CreateCaseDto,
    actorId?: string,
  ) {
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      assertCanCreateCase(header);
      const body: CreateCaseDto = {
        ...dto,
        extraData: { ...(dto.extraData ?? {}), ...receptionExtraData(header) },
      };
      // RO từ phiếu tiếp nhận tạo thẳng ở Báo giá (không đổi trạng thái sau: QUOTED → QUOTED bị chặn).
      const created = await this.cases.create(
        branchId,
        body,
        actorId ?? '',
        m,
        CaseStatus.QUOTED,
      );
      await trackCaseOnWorkshopBoard(m, created.id, actorId);
      header.caseId = created.id;
      header.updatedBy = actorId ?? null;
      await m.save(VehicleReceptionGarage, header);
      return { caseId: created.id, caseCode: created.caseCode };
    });
  }
}
