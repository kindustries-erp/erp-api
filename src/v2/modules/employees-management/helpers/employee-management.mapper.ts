import { EmployeeManagement } from '../entities/employee-management.entity';
import { CreateEmployeeManagementDto } from '../dto/create-employee-management.dto';
import {
  EmployeeBankDto,
  EmployeeBranchDto,
  EmployeeLinkedUserDto,
  EmployeeManagementResponseDto,
} from '../dto/employee-management-response.dto';
import { departmentLabel, employmentTypeLabel } from './employee-org.catalog';
import { maskNationalId } from './national-id.helper';
import {
  normalizeBankAccountName,
  normalizeBankAccountNumber,
} from './employee-bank.rules';

/**
 * Chuyển entity sang response DTO. Hàm thuần, không gọi DB. CCCD luôn được che.
 * `branches`: chi nhánh đã nạp sẵn (theo id); id không có trong map (đã xóa) bị bỏ khỏi `branches`.
 */
export function toEmployeeManagementResponse(
  entity: EmployeeManagement,
  linkedUser: EmployeeLinkedUserDto | null = null,
  branches: ReadonlyMap<string, EmployeeBranchDto> = new Map(),
  banks: ReadonlyMap<string, EmployeeBankDto> = new Map(),
): EmployeeManagementResponseDto {
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    employeeCode: entity.employeeCode,
    fullName: entity.fullName,
    email: entity.email ?? undefined,
    phone: entity.phone ?? undefined,
    status: entity.status,
    address: entity.address ?? undefined,
    notes: entity.notes ?? undefined,
    birthDate: entity.birthDate ?? undefined,
    startDate: entity.startDate ?? undefined,
    leaveDate: entity.leaveDate ?? undefined,
    jobTitle: entity.jobTitle ?? undefined,
    department: entity.department ?? undefined,
    departmentLabel: departmentLabel(entity.department),
    employmentType: entity.employmentType ?? undefined,
    employmentTypeLabel: employmentTypeLabel(entity.employmentType),
    branchIds: entity.branchIds ?? [],
    branches: (entity.branchIds ?? []).flatMap((id) => {
      const b = branches.get(id);
      return b ? [{ id: b.id, code: b.code, name: b.name }] : [];
    }),
    bankId: entity.bankId ?? undefined,
    bank: (entity.bankId && banks.get(entity.bankId)) || null,
    bankAccountNumber: entity.bankAccountNumber ?? undefined,
    bankAccountName: entity.bankAccountName ?? undefined,
    bankBranch: entity.bankBranch ?? undefined,
    nationalIdMasked: maskNationalId(entity.nationalId),
    linkedUser,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

/** `undefined` giữ nguyên (không ghi), `null` xóa giá trị, chuỗi ISO đổi thành Date. */
const toDate = (value: string | null | undefined): Date | null | undefined =>
  value == null ? value : new Date(value);

/** Cột bắt buộc không nhận null: bỏ qua thay vì ghi null xuống DB. */
const required = <T>(value: T | null | undefined): T | undefined =>
  value ?? undefined;

/**
 * Chuyển DTO sang dạng ghi vào entity (ISO string thành Date).
 * Bỏ key `undefined` để cập nhật một phần không ghi đè giá trị cũ; `null` xóa giá trị (cột nullable).
 * Không ghi `userId`/`extraData`.
 */
export function toEmployeeManagementEntityFields(
  dto: Partial<CreateEmployeeManagementDto>,
): Partial<EmployeeManagement> {
  const fields: Partial<EmployeeManagement> = {
    employeeCode: required(dto.employeeCode),
    fullName: required(dto.fullName),
    email: dto.email,
    phone: dto.phone,
    status: required(dto.status),
    address: dto.address,
    notes: dto.notes,
    birthDate: toDate(dto.birthDate),
    startDate: toDate(dto.startDate),
    leaveDate: toDate(dto.leaveDate),
    jobTitle: dto.jobTitle,
    department: dto.department,
    employmentType: dto.employmentType,
    branchIds: dto.branchIds ? [...new Set(dto.branchIds)] : undefined,
    bankId: dto.bankId,
    bankAccountNumber: dto.bankAccountNumber
      ? normalizeBankAccountNumber(dto.bankAccountNumber)
      : dto.bankAccountNumber,
    bankAccountName: dto.bankAccountName
      ? normalizeBankAccountName(dto.bankAccountName)
      : dto.bankAccountName,
    bankBranch: dto.bankBranch,
    nationalId: dto.nationalId,
  };
  return Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  ) as Partial<EmployeeManagement>;
}
