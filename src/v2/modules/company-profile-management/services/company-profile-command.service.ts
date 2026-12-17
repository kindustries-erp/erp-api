import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { AbstractCompanyProfileCommandService } from '@/v2/core/company-profile-core';
import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { CompanyProfileManagement } from '../entities/company-profile-management.entity';
import { CompanyProfileQueryService } from './company-profile-query.service';

@Injectable()
export class CompanyProfileCommandService extends AbstractCompanyProfileCommandService<CompanyProfileManagement> {
  constructor(
    @InjectDataSource() dataSource: DataSource,
    @InjectRepository(CompanyProfileManagement)
    repository: Repository<CompanyProfileManagement>,
    queryService: CompanyProfileQueryService,
  ) {
    super(dataSource, repository, queryService);
  }

  /**
   * Mirror 1 chiều các trường hồ sơ sang bảng legacy `company_profile` trong cùng transaction
   * (không chạm các cột `gdt_portal_*`).
   */
  protected override async afterSave(
    manager: EntityManager,
    saved: CompanyProfileManagement,
  ): Promise<void> {
    const legacyRepo = manager.getRepository(CompanyProfile);
    let legacy = await legacyRepo.findOne({
      where: { id: saved.id },
    });
    if (!legacy) {
      legacy = await legacyRepo.findOne({
        where: {},
        order: { created_at: 'ASC' },
      });
    }
    if (!legacy) {
      legacy = legacyRepo.create({
        id: saved.id,
        company_name: saved.companyName,
      });
    }

    legacy.company_name = saved.companyName;
    legacy.tax_code = saved.taxCode;
    legacy.address = saved.address;
    legacy.mobi_phone = saved.mobiPhone;
    legacy.email = saved.email;
    legacy.note = saved.note;
    legacy.logo = saved.logo;

    await legacyRepo.save(legacy);
  }
}
