import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { CareReceptionNoticeService } from '@/v2/modules/customer-care-garage/services/care-reception-notice.service';
import { VehicleCheckTemplatesGarageService } from '@/v2/modules/vehicle-check-templates-garage/vehicle-check-templates-garage.service';
import { CancelVehicleReceptionDto } from '../dto/vehicle-reception.dto';
import { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import { VehicleReceptionPhotoGarage } from '../entities/vehicle-reception-photo.entity';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';
import {
  buildDeliveryChecks,
  findMissingPhotos,
} from '../helpers/reception-checklist.builder';
import { assertTransition } from '../helpers/reception-status.rules';
import { lockReception } from './vehicle-reception-command.service';

/**
 * Chuyển trạng thái phiếu tiếp nhận (khóa `pessimistic_write` header):
 * nhận xe (kiểm ảnh bắt buộc theo Setting, sinh checklist lần giao), giao xe, hủy, xóa mềm nháp.
 * Nhận xe xong thì xếp tin Zalo xác nhận (chiến dịch `RECEPTION_RECEIVED`, nếu đang bật).
 */
@Injectable()
export class VehicleReceptionWorkflowService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly templates: VehicleCheckTemplatesGarageService,
    private readonly careNotice: CareReceptionNoticeService,
  ) {}

  async receive(id: string, actorId?: string) {
    const received = await this.receiveInTransaction(id, actorId);
    // Sau commit; lỗi xếp tin chỉ ghi log, không làm hỏng việc nhận xe.
    await this.careNotice.enqueueOnReceive(received.id);
    return received;
  }

  private receiveInTransaction(id: string, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      assertTransition(header.status, ReceptionStatus.RECEIVED);

      const [tree, checks, photos] = await Promise.all([
        this.templates.findActiveTree(header.bodyType, m),
        m.find(VehicleReceptionCheckGarage, {
          where: { receptionId: id, stage: ReceptionStage.RECEPTION },
        }),
        m.find(VehicleReceptionPhotoGarage, {
          where: {
            receptionId: id,
            stage: ReceptionStage.RECEPTION,
            isDeleted: false,
          },
        }),
      ]);
      const missing = findMissingPhotos(
        tree.photoAngles.filter((a) => a.isRequired),
        checks,
        photos,
      );
      if (missing.angles.length || missing.items.length) {
        const parts = [
          missing.angles.length
            ? `góc chụp bắt buộc: ${missing.angles.join(', ')}`
            : '',
          missing.items.length
            ? `hạng mục NG cần ảnh: ${missing.items.join(', ')}`
            : '',
        ].filter(Boolean);
        throw new BadRequestException(`Còn thiếu ảnh (${parts.join('; ')})`);
      }

      header.status = ReceptionStatus.RECEIVED;
      header.receivedAt = new Date();
      header.receivedBy = actorId ?? null;
      header.updatedBy = actorId ?? null;
      await m.save(VehicleReceptionGarage, header);

      const deliverySeeds = buildDeliveryChecks(checks);
      if (deliverySeeds.length) {
        await m.delete(VehicleReceptionCheckGarage, {
          receptionId: id,
          stage: ReceptionStage.DELIVERY,
        });
        await m.insert(
          VehicleReceptionCheckGarage,
          deliverySeeds.map((s) => ({ ...s, receptionId: id })),
        );
      }
      return header;
    });
  }

  async deliver(id: string, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      assertTransition(header.status, ReceptionStatus.DELIVERED);
      header.status = ReceptionStatus.DELIVERED;
      header.deliveredAt = new Date();
      header.deliveredBy = actorId ?? null;
      header.updatedBy = actorId ?? null;
      return m.save(VehicleReceptionGarage, header);
    });
  }

  async cancel(id: string, dto: CancelVehicleReceptionDto, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      assertTransition(header.status, ReceptionStatus.CANCELLED);
      header.status = ReceptionStatus.CANCELLED;
      header.cancelledReason = dto.reason;
      header.updatedBy = actorId ?? null;
      return m.save(VehicleReceptionGarage, header);
    });
  }

  /** Xóa mềm, chỉ phiếu nháp. Phiếu đã nhận xe phải hủy (giữ dấu vết). */
  async remove(id: string, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      if (header.status !== ReceptionStatus.DRAFT) {
        throw new ConflictException(
          'Chỉ xóa được phiếu nháp; phiếu đã nhận xe hãy hủy',
        );
      }
      header.isDeleted = true;
      header.updatedBy = actorId ?? null;
      await m.save(VehicleReceptionGarage, header);
    });
  }
}
