import { Injectable } from '@nestjs/common';
import { toCompanyProfileResponse } from '@/v2/core/company-profile-core';
import type { CompanyProfileResponseDto } from './dto/company-profile-response.dto';
import type { UpdateCompanyProfileDto } from './dto/update-company-profile.dto';
import { CompanyProfileCommandService } from './services/company-profile-command.service';
import { CompanyProfileQueryService } from './services/company-profile-query.service';

@Injectable()
export class CompanyProfileManagementService {
  constructor(
    private readonly queryService: CompanyProfileQueryService,
    private readonly commandService: CompanyProfileCommandService,
  ) {}

  async getProfile(): Promise<CompanyProfileResponseDto> {
    const entity = await this.queryService.getOrCreateSingleton();
    return toCompanyProfileResponse(entity);
  }

  async updateProfile(
    dto: UpdateCompanyProfileDto,
  ): Promise<CompanyProfileResponseDto> {
    const saved = await this.commandService.updateSingleton(dto);
    return toCompanyProfileResponse(saved);
  }
}
