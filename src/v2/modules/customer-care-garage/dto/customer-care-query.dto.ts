import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  CARE_CAMPAIGNS,
  CARE_FEEDBACK_HANDLING_STATUSES,
  CARE_MESSAGE_STATUSES,
  CARE_OPT_OUT_SOURCES,
  type CareFeedbackHandlingStatus,
} from '../entities/customer-care.enums';

/** Nhận `A,B` hoặc `?x=A&x=B` thành mảng (bộ lọc nhiều giá trị của bảng V2). */
const toList = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : value;

/** Lọc nhật ký tin theo chiến dịch: mọi chiến dịch và tin gửi thử. */
const CARE_CAMPAIGN_FILTERS: string[] = [...CARE_CAMPAIGNS, 'TEST'];

class PageQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number = 20;
}

export class QueryCareMessagesDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: `Một hoặc nhiều trạng thái, cách nhau bằng dấu phẩy: ${CARE_MESSAGE_STATUSES.join(', ')}`,
  })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @IsIn([...CARE_MESSAGE_STATUSES], { each: true })
  status?: string[];

  @ApiPropertyOptional({
    description: `Một hoặc nhiều chiến dịch: ${CARE_CAMPAIGN_FILTERS.join(', ')}`,
  })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @IsIn(CARE_CAMPAIGN_FILTERS, { each: true })
  campaign?: string[];

  @ApiPropertyOptional({ description: 'Tìm theo SĐT, biển số, số RO' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  caseId?: string;
}

export class QueryCareFeedbacksDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: `Một hoặc nhiều trạng thái xử lý: ${CARE_FEEDBACK_HANDLING_STATUSES.join(', ')}`,
  })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @IsIn([...CARE_FEEDBACK_HANDLING_STATUSES], { each: true })
  handlingStatus?: string[];

  @ApiPropertyOptional({
    description: 'Tìm theo SĐT, biển số, số RO, tên khách',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ description: 'Chỉ lấy đánh giá ≤ số sao này' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  maxRating?: number;
}

export class UpdateFeedbackHandlingDto {
  @ApiProperty({ enum: [...CARE_FEEDBACK_HANDLING_STATUSES] })
  @IsIn([...CARE_FEEDBACK_HANDLING_STATUSES])
  handlingStatus!: CareFeedbackHandlingStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  handlingNote?: string;
}

export class QueryCareOptOutsDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Gồm cả cờ đã gỡ' })
  @IsOptional()
  @IsIn(['true', 'false'])
  includeRevoked?: string;

  @ApiPropertyOptional({
    description: `Một hoặc nhiều nguồn: ${CARE_OPT_OUT_SOURCES.join(', ')}`,
  })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @IsIn([...CARE_OPT_OUT_SOURCES], { each: true })
  source?: string[];

  @ApiPropertyOptional({ description: 'Tìm theo SĐT' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  search?: string;
}

export class CreateCareOptOutDto {
  @ApiProperty({ description: 'SĐT khách không nhận tin' })
  @IsString()
  @MaxLength(20)
  phone!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class RevokeCareOptOutDto {
  @ApiPropertyOptional({
    description: 'Bắt buộc khi gỡ cờ do khách rút đồng ý trên Zalo',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class QueryCareMonthlyReportDto {
  @ApiProperty({ description: 'Tháng YYYY-MM (giờ VN)' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;
}
