import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class EmployeeLinkedUserDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  email: string;
}

export class EmployeeBranchDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  code: string;

  @ApiProperty()
  name: string;
}

export class EmployeeBankDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: 'VCB' })
  code: string;

  @ApiProperty({ example: 'Vietcombank' })
  shortName: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ example: '970436' })
  bin: string;

  @ApiPropertyOptional()
  logoUrl?: string | null;
}

/** Hình dạng dữ liệu trả ra API. Không trả entity; CCCD chỉ trả bản che. */
export class EmployeeManagementResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;

  @ApiProperty()
  employeeCode: string;

  @ApiProperty()
  fullName: string;

  @ApiPropertyOptional()
  email?: string;

  @ApiPropertyOptional()
  phone?: string;

  @ApiProperty()
  status: string;

  @ApiPropertyOptional()
  address?: string;

  @ApiPropertyOptional()
  notes?: string;

  @ApiPropertyOptional()
  birthDate?: Date;

  @ApiPropertyOptional()
  startDate?: Date;

  @ApiPropertyOptional()
  leaveDate?: Date;

  @ApiPropertyOptional()
  jobTitle?: string;

  @ApiPropertyOptional({ description: 'Mã phòng ban' })
  department?: string;

  @ApiPropertyOptional({ description: 'Tên phòng ban (mã lạ giữ nguyên)' })
  departmentLabel?: string;

  @ApiPropertyOptional({ description: 'Mã hình thức làm việc' })
  employmentType?: string;

  @ApiPropertyOptional({ description: 'Tên hình thức làm việc' })
  employmentTypeLabel?: string;

  @ApiProperty({ type: [String], description: 'Các chi nhánh làm việc' })
  branchIds: string[];

  @ApiProperty({
    type: () => [EmployeeBranchDto],
    description: 'Chi nhánh (chưa xóa) theo thứ tự của branchIds',
  })
  branches: EmployeeBranchDto[];

  @ApiPropertyOptional({ description: 'Ngân hàng nhận lương' })
  bankId?: string;

  @ApiPropertyOptional({ type: () => EmployeeBankDto, nullable: true })
  bank: EmployeeBankDto | null;

  @ApiPropertyOptional()
  bankAccountNumber?: string;

  @ApiPropertyOptional({ description: 'Tên chủ tài khoản (HOA, không dấu)' })
  bankAccountName?: string;

  @ApiPropertyOptional()
  bankBranch?: string;

  @ApiPropertyOptional({ description: 'CCCD đã che, ví dụ ********1234' })
  nationalIdMasked?: string;

  @ApiPropertyOptional({ type: () => EmployeeLinkedUserDto })
  linkedUser?: EmployeeLinkedUserDto | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
