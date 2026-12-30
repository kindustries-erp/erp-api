import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import type { CaseStatus } from '../entities/case-garage.enums';
import type { CaseMatchedBy } from '../services/case-question-match.service';

export class AskCaseDto {
  @ApiProperty({
    description:
      'Câu hỏi có biển số, số phiếu dịch vụ, số tiền hoặc tên khách hàng',
    example: 'GR-PDV2612-0065',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  question: string;

  @ApiPropertyOptional({
    description: 'Phiếu đã chọn trong danh sách; có thì bỏ qua câu hỏi',
  })
  @IsOptional()
  @IsUUID()
  caseId?: string;
}

/** Một phiếu trong danh sách để chọn. */
export interface CaseAnswerChoice {
  caseId: string;
  caseCode: string;
  status: CaseStatus;
  /** Tên trạng thái như trên bảng Phiếu dịch vụ. */
  statusName: string;
  licensePlate: string | null;
  customerName: string | null;
  /** Ngày xếp kỳ (YYYY-MM-DD): ngày kết thúc, phiếu chưa xong là ngày tiếp nhận. */
  day: string | null;
  matchedBy: CaseMatchedBy[];
  voucherCodes: string[];
}

/** Số liệu của một phiếu, cùng nguồn với bảng Phiếu dịch vụ. */
export interface CaseAnswerCase {
  caseId: string;
  caseCode: string;
  status: CaseStatus;
  /** Tên trạng thái như trên bảng Phiếu dịch vụ. */
  statusName: string;
  licensePlate: string | null;
  vehicleName: string | null;
  customerName: string | null;
  insurerName: string | null;
  /** Ngày theo giờ Việt Nam (YYYY-MM-DD). */
  receivedAt: string | null;
  completedAt: string | null;
  totalAmount: number | null;
  customerAmount: number | null;
  insurerAmount: number | null;
  paidAmount: number;
  /** `null` khi phiếu chưa kết thúc: chưa có khoản phải thu. */
  outstandingAmount: number | null;
}

export type CaseAnswer =
  | { type: 'CASE'; case: CaseAnswerCase }
  | { type: 'CHOICES'; total: number; choices: CaseAnswerChoice[] }
  | { type: 'NOT_FOUND' };
