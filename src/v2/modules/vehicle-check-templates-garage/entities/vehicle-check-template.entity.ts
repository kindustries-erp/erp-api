import { Column, Entity, Index } from 'typeorm';

import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import {
  CheckResult,
  CheckResultType,
  CheckTemplateKind,
  VehicleBodyType,
} from './vehicle-check-template.enums';

/**
 * Cấu hình phiếu tiếp nhận xe garage dạng cây (bảng `vehicle_check_templates_garage`):
 * - `SECTION`: khối kiểm tra (gốc, `parentId` null, bắt buộc `resultType`).
 * - `ITEM`: hạng mục trong khối (`parentId` = khối).
 * - `PHOTO_ANGLE`: góc chụp ảnh (gốc), `isRequired` = bắt buộc chụp trước khi nhận xe.
 * Cột chỉ có nghĩa với một loại dòng thì để mặc định ở loại còn lại; ràng buộc CHECK nằm trong migration.
 * Phiếu lưu lại tên tại thời điểm lập, nên sửa hay tắt dòng ở đây không làm đổi phiếu cũ.
 */
@Entity('vehicle_check_templates_garage')
@Index('IDX_vehicle_check_templates_garage_parent', ['parentId'])
@Index('IDX_vehicle_check_templates_garage_kind', ['kind'])
export class VehicleCheckTemplateGarage extends CoreSoftDeletableEntity {
  @Column({ type: 'varchar', length: 20 })
  kind: CheckTemplateKind;

  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  /** Chỉ dòng SECTION. */
  @Column({
    type: 'varchar',
    length: 20,
    name: 'result_type',
    nullable: true,
  })
  resultType: CheckResultType | null;

  /** Chỉ dòng SECTION: có ô "Khác…" ghi tay. */
  @Column({ type: 'boolean', name: 'allow_other_note', default: false })
  allowOtherNote: boolean;

  /** ITEM, PHOTO_ANGLE: kiểu xe áp dụng; mảng rỗng = mọi kiểu xe. */
  @Column({
    type: 'text',
    array: true,
    name: 'body_types',
    default: () => "'{}'",
  })
  bodyTypes: VehicleBodyType[];

  /** Chỉ ITEM: biểu tượng (đèn cảnh báo). */
  @Column({ type: 'varchar', length: 50, nullable: true })
  icon: string | null;

  /** Chỉ ITEM: kết quả chọn sẵn khi tạo phiếu. */
  @Column({
    type: 'varchar',
    length: 10,
    name: 'default_result',
    nullable: true,
  })
  defaultResult: CheckResult | null;

  /** Chỉ ITEM: chọn NG thì phải có ảnh gắn vào hạng mục. */
  @Column({ type: 'boolean', name: 'require_photo_when_ng', default: false })
  requirePhotoWhenNg: boolean;

  /** Chỉ PHOTO_ANGLE: bắt buộc chụp trước khi nhận xe. */
  @Column({ type: 'boolean', name: 'is_required', default: false })
  isRequired: boolean;

  @Column({ type: 'smallint', name: 'sort_order', default: 0 })
  sortOrder: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  /** Dòng seed mặc định: không cho xóa, chỉ cho tắt và đổi tên. */
  @Column({ type: 'boolean', name: 'is_system', default: false })
  isSystem: boolean;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;
}
