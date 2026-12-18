import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { FileCategory } from '@/v2/core/platform/file-attachments';

const CATEGORIES = [
  FileCategory.HOA_DON,
  FileCategory.BANG_KE,
  FileCategory.HOP_DONG,
  FileCategory.KHAC,
];

export class UploadProcurementRequestAttachmentBodyDto {
  @ApiPropertyOptional({ enum: CATEGORIES, default: FileCategory.KHAC })
  @IsOptional()
  @IsIn(CATEGORIES)
  category?: FileCategory;
}

export class ProcurementRequestAttachmentDownloadQueryDto {
  @ApiPropertyOptional({
    description: 'true: mở xem trước (inline); mặc định tải về',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  inline?: boolean;
}
