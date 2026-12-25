import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApprovalInboxDocType } from '../config/approvals-inbox.config';

/** Tham số danh sách hộp duyệt: phân trang và lọc theo loại chứng từ. */
export class QueryApprovalsInboxDto {
  @ApiPropertyOptional({ default: 1, description: 'Số trang (bắt đầu từ 1)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @ApiPropertyOptional({
    enum: ApprovalInboxDocType,
    description:
      'Chỉ lấy một loại chứng từ; bỏ trống là mọi loại có quyền duyệt',
  })
  @IsOptional()
  @IsEnum(ApprovalInboxDocType)
  docType?: ApprovalInboxDocType;
}
