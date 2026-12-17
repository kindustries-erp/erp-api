import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Sửa cài đặt chiến dịch (plan 4.0, D13). Chỉ field gửi lên mới đổi.
 * Ràng buộc chéo (giờ bắt đầu < giờ kết thúc, có template mới được bật, kết nối Zalo OK)
 * kiểm ở service và trả 400 kèm lý do.
 */
export class UpdateCareSettingDto {
  @ApiPropertyOptional({ description: 'Bật/tắt chiến dịch' })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({
    description: 'Tin cảm ơn: gửi sau N ngày kể từ ngày giao xe (1–30)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  delayDays?: number;

  @ApiPropertyOptional({ description: 'Sinh nhật: gửi trước N ngày (0–7)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(7)
  daysBefore?: number;

  @ApiPropertyOptional({ description: 'Giờ bắt đầu gửi (0–23, giờ VN)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(23)
  sendHourFrom?: number;

  @ApiPropertyOptional({ description: 'Giờ kết thúc gửi (1–24, giờ VN)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  sendHourTo?: number;

  @ApiPropertyOptional({ description: 'Không gửi Chủ nhật' })
  @IsOptional()
  @IsBoolean()
  skipSunday?: boolean;

  @ApiPropertyOptional({ description: 'ID template ZBS' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9_-]+$/)
  templateId?: string;

  @ApiPropertyOptional({
    description:
      'Tham số template → nguồn dữ liệu ERP (customerName, licensePlate, caseCode, deliveredDate, garageName)',
  })
  @IsOptional()
  @IsObject()
  templateParamMap?: Record<string, string>;

  @ApiPropertyOptional({
    description:
      'Chỉ xét phiếu giao xe từ mốc này; không lùi quá N + 2 ngày. Bỏ trống khi bật = thời điểm bật',
  })
  @IsOptional()
  @IsDateString()
  activeFrom?: string;

  @ApiPropertyOptional({
    description: 'Mỗi SĐT tối đa 1 tin của chiến dịch trong N ngày (0–30)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(30)
  dedupeDays?: number;

  @ApiPropertyOptional({
    description: 'Tổng tin mọi chiến dịch cho 1 SĐT trong 30 ngày (1–10)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxPerPhone30d?: number;

  @ApiPropertyOptional({
    description: 'Đánh giá ≤ ngưỡng thì báo quản lý (1–5)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  lowRatingThreshold?: number;

  @ApiPropertyOptional({
    description: 'User nhận thông báo đánh giá thấp',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  lowRatingNotifyUserIds?: string[];
}

/** Gửi thử tới SĐT thuộc `ZALO_DEV_ALLOWED_PHONES` (plan 4.8 C). */
export class TestSendCareDto {
  @ApiProperty({ description: 'SĐT nhận thử (phải thuộc danh sách cho phép)' })
  @IsString()
  @MaxLength(20)
  phone!: string;

  @ApiPropertyOptional({
    description: 'Giá trị tham số template; bỏ trống thì dùng dữ liệu mẫu',
  })
  @IsOptional()
  @IsObject()
  templateData?: Record<string, string>;
}
