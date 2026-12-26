import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  PickType,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { FlowCommandDto } from '@/v2/core/flows/base';
import { GarageCashflowQrFieldsDto } from '@/v2/modules/cashflow-garage/dto/cashflow-qr-fields.dto';
import {
  CashflowVoucherCaseSplitDto,
  GARAGE_VOUCHER_MAX_CASE_SPLITS,
} from '@/v2/modules/cashflow-garage/dto/create-cashflow-voucher-garage.dto';
import type { DiagnosisParty } from '../helpers/diagnosis.types';

/** Lập phiếu thu từ một dòng tiền. Số tiền, ngày, phương thức server lấy theo dòng tiền, không nhận từ client. */
export class CreateReceiptFromLineDto extends IntersectionType(
  PickType(FlowCommandDto, ['dryRun'] as const),
  GarageCashflowQrFieldsDto,
) {
  @ApiProperty({ description: 'Dòng tiền vào (sao kê hoặc sổ quỹ)' })
  @IsUUID()
  managementId: string;

  @ApiProperty({ enum: ['CUSTOMER', 'INSURER'], description: 'Bên trả tiền' })
  @IsIn(['CUSTOMER', 'INSURER'])
  party: DiagnosisParty;

  @ApiProperty({
    type: [CashflowVoucherCaseSplitDto],
    description:
      'Chia tiền cho phiếu dịch vụ, mỗi phiếu tối đa bằng số còn nợ. Còn tiền chưa chia thì bắt buộc `note`.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(GARAGE_VOUCHER_MAX_CASE_SPLITS)
  @ArrayUnique((s: CashflowVoucherCaseSplitDto) => s.caseId, {
    message: 'Mỗi phiếu dịch vụ chỉ được chọn một lần',
  })
  @ValidateNested({ each: true })
  @Type(() => CashflowVoucherCaseSplitDto)
  caseSplits: CashflowVoucherCaseSplitDto[];

  @ApiProperty({ description: 'Đối tượng nộp tiền' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  partnerName: string;

  @ApiPropertyOptional({
    description: 'Nội dung thu trong danh mục; bỏ trống thì theo bên trả',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  paymentContent?: string;

  @ApiPropertyOptional({ description: 'Ghi chú của phiếu' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
