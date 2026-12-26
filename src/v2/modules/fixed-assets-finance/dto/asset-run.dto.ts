import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class RunPreviewQueryDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' })
  period: string;
}

export class PostRunDto extends RunPreviewQueryDto {
  @ApiPropertyOptional({ description: 'Trống thì lấy chi nhánh đang chọn' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ReopenRunDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class AssetReportQueryDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' })
  from: string;

  @ApiProperty({ example: '2027-03' })
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' })
  to: string;
}

export const RUN_STATES = ['POSTED', 'READY', 'BLOCKED', 'EMPTY'] as const;
export type RunState = (typeof RUN_STATES)[number];

export class RunSplitResponseDto {
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty() expenseAccountId: string;
  @ApiProperty() amount: number;
}

export class RunLineResponseDto {
  @ApiProperty() assetId: string;
  @ApiProperty() assetCode: string;
  @ApiProperty() name: string;
  @ApiProperty() assetClass: string;
  @ApiProperty() branchId: string;
  @ApiProperty() invoiceFlag: 0 | 1;
  @ApiProperty() originalCost: number;
  @ApiProperty() amount: number;
  @ApiProperty() accumulatedAfter: number;
  @ApiProperty() remainingAfter: number;
  @ApiProperty({ type: [RunSplitResponseDto] }) splits: RunSplitResponseDto[];
}

export class RunBranchResponseDto {
  @ApiProperty() branchId: string;
  @ApiProperty() branchName: string;
  @ApiProperty({ enum: RUN_STATES }) state: RunState;
  @ApiProperty({ nullable: true }) runId: string | null;
  @ApiProperty({ nullable: true }) postedAt: Date | null;
  @ApiProperty() totalAmount: number;
  @ApiProperty() assetCount: number;
  @ApiProperty({ description: 'Số thẻ nháp chưa đưa vào dùng' })
  draftCount: number;
  @ApiProperty({
    type: [String],
    description: 'Mã tài sản còn tháng trước chưa chốt',
  })
  blockedBy: string[];
}

export class RunPreviewResponseDto {
  @ApiProperty() period: string;
  @ApiProperty() totalAmount: number;
  @ApiProperty({ type: [RunBranchResponseDto] })
  branches: RunBranchResponseDto[];
  @ApiProperty({ type: [RunLineResponseDto] }) lines: RunLineResponseDto[];
}
