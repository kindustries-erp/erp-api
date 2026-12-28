import { ApiProperty } from '@nestjs/swagger';
import {
  ASSET_CLASSES,
  type AssetClass,
  ASSET_SOURCES,
  type AssetSource,
  ASSET_STATUSES,
  type AssetStatus,
} from '../fixed-assets.constants';

export class AssetCategoryResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ASSET_CLASSES }) assetClass: AssetClass;
  @ApiProperty() defaultMonths: number;
  @ApiProperty() thresholdAmount: number;
  @ApiProperty({ nullable: true }) accumulatedAccountId: string | null;
  @ApiProperty({ nullable: true }) expenseAccountId: string | null;
  @ApiProperty({ nullable: true }) note: string | null;
  @ApiProperty() isActive: boolean;
}

export class AssetAllocationResponseDto {
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty({ nullable: true }) expenseAccountId: string | null;
  @ApiProperty() percent: number;
}

export class AssetChargeResponseDto {
  @ApiProperty() period: string;
  @ApiProperty() amount: number;
  @ApiProperty() accumulatedAfter: number;
}

export class AssetEventResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() eventType: string;
  @ApiProperty() eventDate: string;
  @ApiProperty({ nullable: true }) note: string | null;
  @ApiProperty({ nullable: true }) actorEmail: string | null;
  @ApiProperty() createdAt: Date;
}

export class FixedAssetResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() assetCode: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ASSET_CLASSES }) assetClass: AssetClass;
  @ApiProperty({ nullable: true }) categoryId: string | null;
  @ApiProperty({ nullable: true }) categoryName: string | null;
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty({ enum: [0, 1] }) invoiceFlag: 0 | 1;
  @ApiProperty({ enum: ASSET_STATUSES }) status: AssetStatus;
  @ApiProperty({ enum: ASSET_SOURCES }) sourceType: AssetSource;
  @ApiProperty({ nullable: true }) orderId: string | null;
  @ApiProperty({ nullable: true }) orderNo: string | null;
  @ApiProperty({ nullable: true }) supplierName: string | null;
  @ApiProperty() originalCost: number;
  @ApiProperty() accumulated: number;
  @ApiProperty() remaining: number;
  @ApiProperty() monthlyAmount: number;
  @ApiProperty({ nullable: true }) months: number | null;
  @ApiProperty() chargedMonths: number;
  @ApiProperty({ nullable: true }) chargedThrough: string | null;
  @ApiProperty({ nullable: true }) inUseDate: string | null;
  @ApiProperty({ nullable: true }) startPeriod: string | null;
  @ApiProperty() openingMonths: number;
  @ApiProperty() openingAccumulated: number;
  @ApiProperty({ nullable: true }) expenseAccountId: string | null;
  @ApiProperty({ nullable: true }) holderEmployeeId: string | null;
  @ApiProperty({ nullable: true }) holderName: string | null;
  @ApiProperty({ nullable: true }) location: string | null;
  @ApiProperty({ nullable: true }) serialNo: string | null;
  @ApiProperty({ nullable: true }) note: string | null;
  @ApiProperty({ nullable: true }) disposedAt: string | null;
  @ApiProperty() createdAt: Date;
}

export class FixedAssetDetailResponseDto extends FixedAssetResponseDto {
  @ApiProperty({ type: [AssetAllocationResponseDto] })
  allocations: AssetAllocationResponseDto[];
  @ApiProperty({ type: [AssetChargeResponseDto] })
  charges: AssetChargeResponseDto[];
  @ApiProperty({ type: [AssetEventResponseDto] })
  events: AssetEventResponseDto[];
  @ApiProperty({
    type: [String],
    description: 'Mã cảnh báo giá trị và thời gian so với nhóm tài sản',
  })
  warnings: string[];
}
