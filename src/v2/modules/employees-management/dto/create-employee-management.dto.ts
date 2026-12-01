import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  EMPLOYEE_DEPARTMENT_CODES,
  EMPLOYMENT_TYPE_CODES,
} from '../helpers/employee-org.catalog';
import { ExtraDataField } from '@/v2/core/base-core/dto/extra-data.decorator';
import {
  BANK_ACCOUNT_NUMBER_PATTERN,
  normalizeBankAccountNumber,
} from '../helpers/employee-bank.rules';

export const EMPLOYEE_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

/** CCCD 12 số hoặc CMND 9 số. */
export const NATIONAL_ID_PATTERN = /^(\d{9}|\d{12})$/;

/** DTO tạo nhân viên. Không có `userId`: liên kết tài khoản chỉ đi qua users-management. */
export class CreateEmployeeManagementDto {
  @ApiPropertyOptional({ description: 'Bỏ trống thì tự sinh (NV-001...)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  employeeCode?: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  fullName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  phone?: string | null;

  @ApiPropertyOptional({ enum: EMPLOYEE_STATUSES })
  @IsOptional()
  @IsIn(EMPLOYEE_STATUSES)
  status?: EmployeeStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string | null;

  @ApiPropertyOptional({ description: 'ISO 8601, không ở tương lai' })
  @IsOptional()
  @IsDateString()
  birthDate?: string | null;

  @ApiPropertyOptional({ description: 'ISO 8601' })
  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @ApiPropertyOptional({ description: 'ISO 8601, không trước ngày vào làm' })
  @IsOptional()
  @IsDateString()
  leaveDate?: string | null;

  @ApiPropertyOptional({ description: 'Chức danh' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  jobTitle?: string | null;

  @ApiPropertyOptional({
    enum: EMPLOYEE_DEPARTMENT_CODES,
    description: 'Mã phòng ban (danh mục `GET /api/v2/employees/catalog`)',
  })
  @IsOptional()
  @IsIn(EMPLOYEE_DEPARTMENT_CODES)
  department?: string | null;

  @ApiPropertyOptional({
    enum: EMPLOYMENT_TYPE_CODES,
    description: 'Hình thức làm việc: học việc / thử việc / chính thức',
  })
  @IsOptional()
  @IsIn(EMPLOYMENT_TYPE_CODES)
  employmentType?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Các chi nhánh làm việc (branches_management.id); mảng rỗng = chưa gán chi nhánh',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  branchIds?: string[];

  @ApiPropertyOptional({ description: 'CCCD 12 số hoặc CMND 9 số' })
  @IsOptional()
  @Matches(NATIONAL_ID_PATTERN, { message: 'CCCD phải gồm 9 hoặc 12 chữ số' })
  nationalId?: string | null;

  @ApiPropertyOptional({
    description: 'Ngân hàng nhận lương (banks_management.id); null để xóa',
  })
  @IsOptional()
  @IsUUID()
  bankId?: string | null;

  @ApiPropertyOptional({
    description:
      'Số tài khoản (4–30 chữ/số; khoảng trắng, dấu chấm, gạch ngang được bỏ)',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeBankAccountNumber(value) : value,
  )
  @Matches(BANK_ACCOUNT_NUMBER_PATTERN, {
    message: 'Số tài khoản gồm 4–30 chữ hoặc số',
  })
  bankAccountNumber?: string | null;

  @ApiPropertyOptional({
    description: 'Tên chủ tài khoản (lưu viết HOA không dấu)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  bankAccountName?: string | null;

  @ApiPropertyOptional({ description: 'Chi nhánh ngân hàng' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  bankBranch?: string | null;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
