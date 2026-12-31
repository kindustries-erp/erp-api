import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const money = { maxDecimalPlaces: 2 } as const;

/**
 * Phần đầu phiếu báo giá người dùng nhập cho phiếu NATIVE (lưu vào `cases_garage.quote_detail`).
 * Field không gửi là giữ giá trị cũ, gửi `null` là xóa. Số suy ra (trước thuế, sau chiết khấu, tổng,
 * VAT, sau chế tài, khách trả) do server tính, không nhận từ body.
 */
export class CaseQuoteInputDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerAddress?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  driverName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  engineNumber?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) odometerKm?:
    | number
    | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  previousOdometerKm?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isInsuranceVehicle?: boolean | null;

  @ApiPropertyOptional({ description: 'Khách muốn xuất hóa đơn' })
  @IsOptional()
  @IsBoolean()
  wantsInvoice?: boolean | null;

  @ApiPropertyOptional({
    description:
      'Xe bảo hiểm: tính thuế cho phần BH trả/khách trả. Không gửi hoặc null là theo wantsInvoice',
  })
  @IsOptional()
  @IsBoolean()
  insuranceSplitWithTax?: boolean | null;

  @ApiPropertyOptional({
    description:
      'Bảo hiểm trả. Xe bảo hiểm: server tự tính từ sau chế tài, giá trị gửi lên bị bỏ qua',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  insurerReceivableAmount?: number | null;

  @ApiPropertyOptional({ description: 'Khấu trừ bảo hiểm' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  deductibleAmount?: number | null;

  @ApiPropertyOptional({ description: 'Chế tài bảo hiểm' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  penaltyAmount?: number | null;

  @ApiPropertyOptional({ description: 'Tỷ lệ chiết khấu cả phiếu (%)' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  @Max(100)
  discountRate?: number | null;

  @ApiPropertyOptional({
    description: 'Tiền chiết khấu cả phiếu; có tỷ lệ thì server tính lại',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  discountAmount?: number | null;

  @ApiPropertyOptional({
    description: 'Tên bên bảo hiểm (xe bảo hiểm); tắt xe bảo hiểm thì bị xóa',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  insurerName?: string | null;

  @ApiPropertyOptional({ description: 'Hoa hồng giám định viên' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  insurerCommissionAmount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  assessorName?: string | null;

  @ApiPropertyOptional({ description: 'Hoa hồng môi giới' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  brokerCommissionAmount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  brokerName?: string | null;

  @ApiPropertyOptional({
    description:
      'Nội bộ thanh toán: trừ vào phần khách trả trước thuế, không tính thuế. Gửi field này thì phiếu cũ được tính lại.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  generalCommissionAmount?: number | null;

  @ApiPropertyOptional({ description: 'Chi phí phụ tùng ngoài phiếu' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  externalPartsCost?: number | null;

  @ApiPropertyOptional({ description: 'Chi phí gia công thuê ngoài' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  outsourceLaborCost?: number | null;
}
