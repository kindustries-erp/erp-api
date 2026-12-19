import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import { trackCaseOnWorkshopBoard } from '@/v2/modules/cases-garage/helpers/case-workshop-board.helper';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  assertCanCreateCase,
  assertCaseFree,
} from '../helpers/reception-case-link.rules';
import {
  receptionExtraData,
  toCreateCaseFromReception,
} from '../helpers/reception-to-case.mapper';
import { CaseIntakeService } from './case-intake.service';
import { lockReception } from './vehicle-reception-command.service';

/**
 * Phiếu dịch vụ (RO, `cases_garage`) từ phiếu tiếp nhận:
 * - `draft`: dữ liệu điền sẵn cho form tạo RO (chưa ghi gì).
 * - `createCase`: ghi dữ liệu người dùng đã chỉnh trên form, trong một transaction (khóa phiếu,
 *   lỗi thì rollback cả hai). `extraData.reception` luôn do server ghi. Kết quả luôn ở Báo giá:
 *   - Phiếu tiếp nhận đang gắn phiếu ở Tiếp nhận (chọn sẵn khi lập phiếu): ghi lên phiếu đó, giữ mã.
 *   - Chưa gắn: tạo mới, hoặc dùng lại phiếu Tiếp nhận cùng biển số trên bảng xưởng, rồi gắn.
 */
@Injectable()
export class VehicleReceptionCaseService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly intake: CaseIntakeService,
  ) {}

  async draft(id: string): Promise<CreateCaseDto> {
    const header = await this.dataSource.manager.findOne(
      VehicleReceptionGarage,
      { where: { id, isDeleted: false } },
    );
    if (!header) throw new NotFoundException('Không tìm thấy phiếu tiếp nhận');
    assertCanCreateCase(
      header,
      await findLinkedCase(this.dataSource.manager, header.caseId),
    );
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
      const linked = await findLinkedCase(m, header.caseId, true);
      assertCanCreateCase(header, linked);
      const body: CreateCaseDto = {
        ...dto,
        extraData: { ...(dto.extraData ?? {}), ...receptionExtraData(header) },
      };
      const actor = actorId ?? '';
      if (linked) {
        const promoted = await this.intake.promote(
          m,
          branchId,
          linked,
          body,
          actor,
        );
        return { caseId: promoted.id, caseCode: promoted.caseCode };
      }
      const { case: created } = await this.intake.createOrPromote(
        branchId,
        body,
        actor,
        m,
      );
      await assertCaseFree(m, created.id, header.id);
      await trackCaseOnWorkshopBoard(m, created.id, actorId);
      header.caseId = created.id;
      header.updatedBy = actorId ?? null;
      await m.save(VehicleReceptionGarage, header);
      return { caseId: created.id, caseCode: created.caseCode };
    });
  }
}

/** Phiếu dịch vụ đang gắn (chưa xóa); `lock` khi đọc để ghi trong cùng transaction. */
function findLinkedCase(
  m: EntityManager,
  caseId: string | null,
  lock = false,
): Promise<CaseGarage | null> {
  if (!caseId) return Promise.resolve(null);
  return m.findOne(CaseGarage, {
    where: { id: caseId, isDeleted: false },
    ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
}
