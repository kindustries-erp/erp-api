/** Hợp đồng phản hồi auth v2. Không có `passwordHash`. */
export interface AuthUserDto {
  id: string;
  email: string;
  status: string;
  employeeId: string | null;
}

export interface AuthPreferencesDto {
  theme: unknown;
  language: unknown;
  tableConfigs: unknown;
  uiConfigs: unknown;
}

export interface LoginResultDto {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'Bearer';
  user: AuthUserDto;
  preferences: AuthPreferencesDto;
}

export interface RefreshResultDto {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'Bearer';
}

export interface ProfileEmployeeDto {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  department: string | null;
  /** Nhãn phòng ban theo danh mục (cột `department` lưu mã) */
  departmentLabel: string | null;
  jobTitle: string | null;
  notes: string | null;
  status: string;
  userId: string | null;
}

export interface ProfileDto extends AuthUserDto {
  fullName: string | null;
  phone: string | null;
  department: string | null;
  notes: string | null;
  overriddenFields: string[];
  employee: ProfileEmployeeDto | null;
  roleName: string | null;
  permissions: { resource: string; action: string; conditions: unknown }[];
  preferences: AuthPreferencesDto;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdatedProfileDto {
  id: string;
  email: string;
  fullName: string | null;
  phone: string | null;
  department: string | null;
  notes: string | null;
}
