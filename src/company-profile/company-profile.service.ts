import { Injectable } from '@nestjs/common';
import {
  CompanyProfileManagementService,
  type CompanyProfileResponseDto,
} from '@/v2/modules/company-profile-management';
import type { UpdateCompanyProfileDto } from './dto/update-company-profile.dto';

export interface LegacyCompanyProfileView {
  id: string;
  company_name: string;
  short_name: string | null;
  tax_code: string | null;
  address: string | null;
  mobi_phone: string | null;
  email: string | null;
  note: string | null;
  logo: string | null;
  created_at: Date;
  updated_at: Date;
}

function toLegacyShape(
  dto: CompanyProfileResponseDto,
): LegacyCompanyProfileView {
  return {
    id: dto.id,
    company_name: dto.companyName,
    short_name: dto.shortName,
    tax_code: dto.taxCode,
    address: dto.address,
    mobi_phone: dto.mobiPhone,
    email: dto.email,
    note: dto.note,
    logo: dto.logo,
    created_at: dto.createdAt,
    updated_at: dto.updatedAt,
  };
}

/**
 * Adapter V1 ủy quyền toàn bộ sang V2 `CompanyProfileManagementService`
 * (giữ tương thích route `/api/v1/company-profile` mà không lộ `gdt_portal_*`).
 */
@Injectable()
export class CompanyProfileService {
  constructor(private readonly v2Service: CompanyProfileManagementService) {}

  async getProfile(): Promise<LegacyCompanyProfileView> {
    const data = await this.v2Service.getProfile();
    return toLegacyShape(data);
  }

  async updateProfile(
    dto: UpdateCompanyProfileDto,
  ): Promise<LegacyCompanyProfileView> {
    const data = await this.v2Service.updateProfile({
      companyName: dto.company_name,
      taxCode: dto.tax_code,
      address: dto.address,
      mobiPhone: dto.mobi_phone,
      email: dto.email,
      note: dto.note,
      logo: dto.logo,
    });
    return toLegacyShape(data);
  }
}
