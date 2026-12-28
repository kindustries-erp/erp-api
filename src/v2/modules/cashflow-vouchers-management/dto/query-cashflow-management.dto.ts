import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';

export const CASHFLOW_SOURCE_TYPES = ['BANK', 'CASH'] as const;
export const CASHFLOW_TRANSACTION_TYPES = ['IN', 'OUT'] as const;

const toArray = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

/**
 * Tham số list dòng tiền v2 (sao kê NH + sổ quỹ). `date_from`/`date_to` lọc `trans_date` (ngày giờ VN).
 * Chi nhánh: header `x-erp-branch-id` (một chi nhánh) và/hoặc `branchIds` (nhiều, `__BLANK__` = chưa gán).
 */
export class QueryCashflowManagementDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: CASHFLOW_SOURCE_TYPES })
  @IsOptional()
  @IsIn(CASHFLOW_SOURCE_TYPES)
  sourceType?: 'BANK' | 'CASH';

  @ApiPropertyOptional({
    enum: CASHFLOW_TRANSACTION_TYPES,
    description: 'IN = tiền vào (credit), OUT = tiền ra (debit)',
  })
  @IsOptional()
  @IsIn(CASHFLOW_TRANSACTION_TYPES)
  transactionType?: 'IN' | 'OUT';

  @ApiPropertyOptional({
    type: [String],
    description: 'Nhiều chi nhánh; "__BLANK__" = chưa gán chi nhánh',
  })
  @Transform(toArray)
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  branchIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  bankAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cashBookId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partnerId?: string;

  @ApiPropertyOptional({
    description: 'Khóa đối tượng từ `partners`; bỏ chuyển nội bộ',
  })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  partnerKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  importBatchId?: string;
}

/** Tham số `column-options`: cùng bộ lọc với list cộng tên cột cần gợi ý. */
export class QueryCashflowManagementColumnOptionsDto extends QueryCashflowManagementDto {
  @ApiPropertyOptional({ description: 'Tên cột (whitelist của bảng)' })
  @IsString()
  column: string;
}

/** `POST export/excel/background`: cùng bộ lọc danh sách + cột chọn xuất. */
export class ExportCashflowManagementDto extends QueryCashflowManagementDto {
  @ApiPropertyOptional({
    description: 'Mảng key cột, JSON hoặc chuỗi phân tách dấu phẩy',
  })
  @IsOptional()
  selected_columns?: string[] | string;
}
