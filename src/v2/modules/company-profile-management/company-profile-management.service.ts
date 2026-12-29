import { Injectable } from '@nestjs/common';
import { toCompanyProfileResponse } from '@/v2/core/data/company-profile';
import {
  type AccountingRegime,
  DEFAULT_ACCOUNTING_REGIME,
  isAccountingRegime,
} from './constants/accounting-regime.constants';
import type { CompanyProfileResponseDto } from './dto/company-profile-response.dto';
import type { UpdateCompanyProfileDto } from './dto/update-company-profile.dto';
import type { CompanyProfileManagement } from './entities/company-profile-management.entity';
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
    return toResponse(entity);
  }

  /** Chế độ kế toán đang cấu hình (báo cáo tài chính dùng làm mặc định). */
  async getAccountingRegime(): Promise<AccountingRegime> {
    const entity = await this.queryService.getOrCreateSingleton();
    return regimeOf(entity);
  }

  async updateProfile(
    dto: UpdateCompanyProfileDto,
  ): Promise<CompanyProfileResponseDto> {
    const saved = await this.commandService.updateSingleton(dto);
    return toResponse(saved);
  }
}

const regimeOf = (entity: CompanyProfileManagement): AccountingRegime =>
  isAccountingRegime(entity.accountingRegime)
    ? entity.accountingRegime
    : DEFAULT_ACCOUNTING_REGIME;

const toResponse = (
  entity: CompanyProfileManagement,
): CompanyProfileResponseDto => ({
  ...toCompanyProfileResponse(entity),
  accountingRegime: regimeOf(entity),
  purchaseAccrualAccountId: entity.purchaseAccrualAccountId ?? null,
  saleAccrualAccountId: entity.saleAccrualAccountId ?? null,
});
