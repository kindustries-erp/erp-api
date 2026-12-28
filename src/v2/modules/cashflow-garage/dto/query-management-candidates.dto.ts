import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Tham số tìm dòng sao kê, sổ quỹ để gắn vào phiếu thu chi garage. */
export class QueryManagementCandidatesDto {
  @ApiPropertyOptional({
    description: 'Mã dòng, nội dung, người chuyển hoặc số tiền',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 10, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}

/** Như trên nhưng cho phiếu đang soạn, chưa lưu (hoặc đang sửa: kèm `voucherId`). */
export class QueryDraftManagementCandidatesDto extends QueryManagementCandidatesDto {
  @ApiPropertyOptional({ enum: ['RECEIPT', 'PAYMENT'] })
  @IsIn(['RECEIPT', 'PAYMENT'])
  voucherType: 'RECEIPT' | 'PAYMENT';

  @ApiPropertyOptional({
    description: 'Số tiền phiếu; bỏ trống thì mọi dòng còn tiền đều chọn được',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({ example: '2026-12-27' })
  @IsOptional()
  @IsDateString({ strict: true })
  transDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  licensePlate?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Phiếu đang sửa: không tính phần phiếu này đang dùng',
  })
  @IsOptional()
  @IsUUID('all')
  voucherId?: string;
}
