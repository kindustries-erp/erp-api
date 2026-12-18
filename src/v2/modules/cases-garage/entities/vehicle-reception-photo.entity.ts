import { Column, Entity, Index } from 'typeorm';

import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import { PhotoDamageType, ReceptionStage } from './vehicle-reception.enums';

/**
 * Ảnh tình trạng xe của phiếu (bảng `vehicle_reception_photos_garage`). File thật nằm ở `file_attachments`
 * (owner `GARAGE_VEHICLE_RECEPTION`, category `ANH_XE`); bảng này ghi ảnh chụp góc nào, lúc nhận hay lúc giao,
 * minh chứng cho hạng mục nào. Ảnh chỉ thêm và xóa mềm (giữ dấu vết làm bằng chứng).
 */
@Entity('vehicle_reception_photos_garage')
@Index('IDX_vehicle_reception_photos_garage_reception', [
  'receptionId',
  'stage',
])
@Index('IDX_vehicle_reception_photos_garage_file', ['fileId'])
@Index('IDX_vehicle_reception_photos_garage_check', ['checkId'])
export class VehicleReceptionPhotoGarage extends CoreSoftDeletableEntity {
  @Column({ type: 'uuid', name: 'reception_id' })
  receptionId: string;

  @Column({ type: 'uuid', name: 'file_id' })
  fileId: string;

  @Column({ type: 'varchar', length: 20 })
  stage: ReceptionStage;

  /** Mã góc chụp (dòng PHOTO_ANGLE) tại thời điểm chụp, hoặc `OTHER`. */
  @Column({ type: 'varchar', length: 50 })
  angle: string;

  @Column({ type: 'varchar', length: 255, name: 'angle_name', nullable: true })
  angleName: string | null;

  @Column({ type: 'uuid', name: 'check_id', nullable: true })
  checkId: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'damage_type',
    nullable: true,
  })
  damageType: PhotoDamageType | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'timestamptz', name: 'taken_at', default: () => 'now()' })
  takenAt: Date;

  @Column({ type: 'smallint', name: 'sort_order', default: 0 })
  sortOrder: number;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'uuid', name: 'deleted_by', nullable: true })
  deletedBy: string | null;
}
