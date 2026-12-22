import { Column, Entity, Index } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base';
import { CheckResult } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { ReceptionStage } from './vehicle-reception.enums';

/**
 * Kết quả một hạng mục kiểm tra của phiếu (bảng `vehicle_reception_checks_garage`), theo lần nhận hoặc lần giao.
 * Mã và tên khối, hạng mục lưu lại tại thời điểm lập phiếu; `itemId` chỉ để tham chiếu về cấu hình.
 * Dòng thuộc phiếu (FK ON DELETE CASCADE), không có xóa mềm riêng.
 */
@Entity('vehicle_reception_checks_garage')
@Index(
  'UQ_vehicle_reception_checks_garage_item',
  ['receptionId', 'stage', 'itemCode'],
  { unique: true },
)
@Index('IDX_vehicle_reception_checks_garage_item_id', ['itemId'])
export class VehicleReceptionCheckGarage extends CoreAuditedEntity {
  @Column({ type: 'uuid', name: 'reception_id' })
  receptionId: string;

  @Column({ type: 'varchar', length: 20 })
  stage: ReceptionStage;

  @Column({ type: 'uuid', name: 'item_id', nullable: true })
  itemId: string | null;

  @Column({ type: 'varchar', length: 50, name: 'section_code' })
  sectionCode: string;

  @Column({ type: 'varchar', length: 255, name: 'section_name' })
  sectionName: string;

  @Column({ type: 'varchar', length: 20, name: 'result_type' })
  resultType: string;

  @Column({ type: 'varchar', length: 50, name: 'item_code' })
  itemCode: string;

  @Column({ type: 'varchar', length: 255, name: 'item_name' })
  itemName: string;

  /** Null = chưa kiểm. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  result: CheckResult | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Lưu lại cờ của hạng mục lúc lập phiếu, dùng khi kiểm ảnh bắt buộc. */
  @Column({ type: 'boolean', name: 'require_photo_when_ng', default: false })
  requirePhotoWhenNg: boolean;

  @Column({ type: 'smallint', name: 'sort_order', default: 0 })
  sortOrder: number;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;
}
