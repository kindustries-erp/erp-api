import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** Độ dài tối đa của ghi chú sửa chữa khi hoàn thành. */
export const COMPLETION_NOTE_MAX = 1000;

/** Cấu hình ERP của vụ việc. Field không gửi giữ nguyên. */
export class UpdateCaseConfigDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'null kèm không gửi mã: bỏ phân loại',
  })
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Mã phân loại; bị bỏ qua khi có categoryId',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  classification?: string | null;

  // Cờ không nhận null: chỉ bỏ qua kiểm tra khi không gửi.
  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  excludeFromReports?: boolean;

  @ApiPropertyOptional({
    description:
      'Xe ngoài (OJ) luôn theo hóa đơn đầu ra, giá trị gửi bị bỏ qua',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  excludeFromDebt?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  internalNotes?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Ghi chú sửa chữa in ở báo giá; rỗng hoặc null là xóa',
  })
  @IsOptional()
  @IsString()
  @MaxLength(COMPLETION_NOTE_MAX)
  completionNote?: string | null;

  @ApiPropertyOptional({
    description:
      'Bật chế độ xuất hóa đơn theo hạng mục riêng (dòng hóa đơn khác dòng thực làm, tổng phải bằng). Tắt thì giữ dòng đã nhập.',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  separateInvoiceLines?: boolean;

  @ApiPropertyOptional({
    description:
      'Khóa là id hoặc mã định nghĩa của GARAGE_CASE; giá trị rỗng là xóa',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsObject()
  customAttributes?: Record<string, unknown>;
}
