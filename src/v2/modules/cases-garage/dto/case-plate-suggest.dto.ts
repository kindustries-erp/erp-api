import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Tham số gợi ý biển số đã từng làm (`GET /cases-garage/plate-suggest`). */
export class CasePlateSuggestDto {
  @ApiProperty({ description: 'Một phần biển số, bỏ qua dấu và khoảng trắng' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(30)
  q: string;

  @ApiPropertyOptional({ default: 8 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

/** Một biển số đã từng làm, kèm phiếu gần nhất của biển đó. */
export interface CasePlateSuggestion {
  caseId: string;
  caseCode: string | null;
  licensePlate: string;
  customerName: string | null;
  customerPhone: string | null;
  customerCode: string | null;
  vehicleBrandName: string | null;
  vehicleModelName: string | null;
  issuedAt: Date | null;
  /** Ghi chú sửa chữa gần nhất có nội dung của biển (có thể ở phiếu cũ hơn phiếu gần nhất). */
  lastCompletionNote: CasePlateCompletionNote | null;
}

/** Ghi chú sửa chữa của một phiếu cũ, nhắc lại khi tạo phiếu mới cùng biển. */
export interface CasePlateCompletionNote {
  note: string;
  caseId: string;
  caseCode: string | null;
  completedAt: Date | null;
}
