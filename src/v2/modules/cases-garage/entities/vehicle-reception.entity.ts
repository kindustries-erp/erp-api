import { Column, Entity, Index } from 'typeorm';

import { CoreHeaderEntity } from '@/v2/core/platform/base';
import { VehicleBodyType } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { ReceptionStatus } from './vehicle-reception.enums';

/**
 * Phiếu tiếp nhận và bàn giao xe garage (bảng `vehicle_receptions_garage`).
 * Tạo độc lập, gắn RO (`cases_garage`) sau qua `caseId`; Số RO hiển thị lấy từ `cases_garage.case_code`.
 * Thông tin khách và xe lưu lại tại thời điểm tiếp nhận (không đọc lại từ RO).
 */
@Entity('vehicle_receptions_garage')
@Index('UQ_vehicle_receptions_garage_reception_no', ['receptionNo'], {
  unique: true,
  where: '"is_deleted" = false',
})
@Index('IDX_vehicle_receptions_garage_case', ['caseId'])
@Index('IDX_vehicle_receptions_garage_license_plate', ['licensePlate'])
@Index('IDX_vehicle_receptions_garage_status', ['status'])
@Index('IDX_vehicle_receptions_garage_received_at', ['receivedAt'])
export class VehicleReceptionGarage extends CoreHeaderEntity {
  @Column({ type: 'varchar', length: 30, name: 'reception_no' })
  receptionNo: string;

  @Column({ type: 'uuid', name: 'case_id', nullable: true })
  caseId: string | null;

  declare status: ReceptionStatus;

  @Column({ type: 'varchar', length: 20, name: 'body_type' })
  bodyType: VehicleBodyType;

  /** Khách garage (`garage_customers`); tên, mã, SĐT bên dưới là bản lưu trên phiếu. */
  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'customer_code',
    nullable: true,
  })
  customerCode: string | null;

  @Column({ type: 'varchar', length: 255, name: 'customer_name' })
  customerName: string;

  @Column({
    type: 'varchar',
    length: 30,
    name: 'customer_phone',
    nullable: true,
  })
  customerPhone: string | null;

  @Column({ type: 'varchar', length: 50, name: 'license_plate' })
  licensePlate: string;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'vehicle_brand_name',
    nullable: true,
  })
  vehicleBrandName: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'vehicle_model_name',
    nullable: true,
  })
  vehicleModelName: string | null;

  @Column({ type: 'integer', name: 'odometer_km', nullable: true })
  odometerKm: number | null;

  /** 0 = E, 1 = 1/4, 2 = 1/2, 3 = 3/4, 4 = F. */
  @Column({ type: 'smallint', name: 'fuel_level', nullable: true })
  fuelLevel: number | null;

  @Column({ type: 'text', name: 'customer_request', nullable: true })
  customerRequest: string | null;

  @Column({ type: 'text', name: 'advisor_notes', nullable: true })
  advisorNotes: string | null;

  /** Nội dung ô "Khác…" theo mã khối, ví dụ `{ "BELONGINGS": "ví da" }`. */
  @Column({
    type: 'jsonb',
    name: 'section_notes',
    default: () => "'{}'",
  })
  sectionNotes: Record<string, string>;

  @Column({ type: 'boolean', name: 'test_drive_consent', default: true })
  testDriveConsent: boolean;

  @Column({ type: 'timestamptz', name: 'received_at', nullable: true })
  receivedAt: Date | null;

  @Column({ type: 'uuid', name: 'received_by', nullable: true })
  receivedBy: string | null;

  @Column({ type: 'timestamptz', name: 'delivered_at', nullable: true })
  deliveredAt: Date | null;

  @Column({ type: 'uuid', name: 'delivered_by', nullable: true })
  deliveredBy: string | null;

  @Column({ type: 'text', name: 'cancelled_reason', nullable: true })
  cancelledReason: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;
}
