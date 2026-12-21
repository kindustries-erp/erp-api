import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  CheckResult,
  VehicleBodyType,
} from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import {
  PhotoDamageType,
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';

/** Một dòng danh sách phiếu. */
export class VehicleReceptionListItemDto {
  @ApiProperty() id: string;
  @ApiProperty() receptionNo: string;
  @ApiPropertyOptional({ nullable: true }) caseId: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Số RO' })
  caseCode: string | null;
  @ApiPropertyOptional({
    nullable: true,
    description:
      'Trạng thái RO đang gắn; INTAKE thì vẫn tạo phiếu dịch vụ được từ phiếu này',
  })
  caseStatus: string | null;
  @ApiProperty({ enum: ReceptionStatus }) status: ReceptionStatus;
  @ApiProperty({ enum: VehicleBodyType }) bodyType: VehicleBodyType;
  @ApiPropertyOptional({ nullable: true, description: 'Khách garage' })
  customerId: string | null;
  @ApiPropertyOptional({ nullable: true }) customerCode: string | null;
  @ApiProperty() customerName: string;
  @ApiPropertyOptional({ nullable: true }) customerPhone: string | null;
  @ApiProperty() licensePlate: string;
  @ApiPropertyOptional({ nullable: true }) vehicleBrandName: string | null;
  @ApiPropertyOptional({ nullable: true }) vehicleModelName: string | null;
  @ApiPropertyOptional({ nullable: true }) odometerKm: number | null;
  @ApiPropertyOptional({ nullable: true }) fuelLevel: number | null;
  @ApiPropertyOptional({ nullable: true }) receivedAt: string | null;
  @ApiPropertyOptional({ nullable: true }) deliveredAt: string | null;
  @ApiProperty() createdAt: string;
  @ApiProperty() updatedAt: string;
}

export class VehicleReceptionPhotoDto {
  @ApiProperty() id: string;
  @ApiProperty() fileId: string;
  @ApiProperty({ enum: ReceptionStage }) stage: ReceptionStage;
  @ApiProperty() angle: string;
  @ApiPropertyOptional({ nullable: true }) angleName: string | null;
  @ApiPropertyOptional({ nullable: true }) checkId: string | null;
  @ApiPropertyOptional({ enum: PhotoDamageType, nullable: true })
  damageType: PhotoDamageType | null;
  @ApiPropertyOptional({ nullable: true }) note: string | null;
  @ApiPropertyOptional({ nullable: true }) fileName: string | null;
  @ApiPropertyOptional({ nullable: true }) mimeType: string | null;
  @ApiProperty() takenAt: string;
  @ApiProperty() sortOrder: number;
}

export class VehicleReceptionCheckDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional({ nullable: true }) itemId: string | null;
  @ApiProperty() itemCode: string;
  @ApiProperty() itemName: string;
  @ApiPropertyOptional({ enum: CheckResult, nullable: true })
  result: CheckResult | null;
  @ApiPropertyOptional({ nullable: true }) note: string | null;
  @ApiProperty() requirePhotoWhenNg: boolean;
  @ApiProperty() sortOrder: number;
  @ApiProperty({ type: [String], description: 'Id ảnh gắn vào hạng mục' })
  photoIds: string[];
}

export class VehicleReceptionCheckSectionDto {
  @ApiProperty() sectionCode: string;
  @ApiProperty() sectionName: string;
  @ApiProperty() resultType: string;
  @ApiPropertyOptional({ nullable: true, description: 'Ô "Khác…"' })
  otherNote: string | null;
  @ApiProperty({ type: [VehicleReceptionCheckDto] })
  items: VehicleReceptionCheckDto[];
}

export class VehicleReceptionChecksByStageDto {
  @ApiProperty({ type: [VehicleReceptionCheckSectionDto] })
  RECEPTION: VehicleReceptionCheckSectionDto[];
  @ApiProperty({ type: [VehicleReceptionCheckSectionDto] })
  DELIVERY: VehicleReceptionCheckSectionDto[];
}

export class VehicleReceptionPhotosByStageDto {
  @ApiProperty({ type: [VehicleReceptionPhotoDto] })
  RECEPTION: VehicleReceptionPhotoDto[];
  @ApiProperty({ type: [VehicleReceptionPhotoDto] })
  DELIVERY: VehicleReceptionPhotoDto[];
}

/** Chi tiết phiếu: header + checklist nhóm theo lần kiểm, khối + ảnh theo lần kiểm. */
export class VehicleReceptionDetailDto extends VehicleReceptionListItemDto {
  @ApiPropertyOptional({ nullable: true }) customerRequest: string | null;
  @ApiPropertyOptional({ nullable: true }) advisorNotes: string | null;
  @ApiProperty({ type: Object }) sectionNotes: Record<string, string>;
  @ApiProperty() testDriveConsent: boolean;
  @ApiPropertyOptional({ nullable: true }) receivedBy: string | null;
  @ApiPropertyOptional({ nullable: true }) deliveredBy: string | null;
  @ApiPropertyOptional({ nullable: true }) cancelledReason: string | null;
  @ApiPropertyOptional({ nullable: true }) createdBy: string | null;
  @ApiProperty({ type: Object }) extraData: Record<string, unknown>;
  @ApiProperty({ type: VehicleReceptionChecksByStageDto })
  checks: VehicleReceptionChecksByStageDto;
  @ApiProperty({ type: VehicleReceptionPhotosByStageDto })
  photos: VehicleReceptionPhotosByStageDto;
}

export class VehicleReceptionListResponseDto {
  @ApiProperty({ type: [VehicleReceptionListItemDto] })
  items: VehicleReceptionListItemDto[];
  @ApiProperty({ type: PaginationMetaDto })
  pagination: PaginationMetaDto;
}
