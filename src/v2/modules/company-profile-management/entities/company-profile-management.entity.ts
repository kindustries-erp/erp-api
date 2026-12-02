import { Entity } from 'typeorm';
import { BaseCompanyProfileEntity } from '@/v2/core/company-profile-core';

/**
 * Hồ sơ công ty (V2). Bảng `company_profile_management`, tách khỏi bảng legacy
 * `company_profile` (giữ các cột `gdt_portal_*` cho đồng bộ hóa đơn thuế).
 */
@Entity({ name: 'company_profile_management' })
export class CompanyProfileManagement extends BaseCompanyProfileEntity {}
