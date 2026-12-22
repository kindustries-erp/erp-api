import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AbstractCompanyProfileQueryService } from '@/v2/core/data/company-profile';
import { CompanyProfileManagement } from '../entities/company-profile-management.entity';

@Injectable()
export class CompanyProfileQueryService extends AbstractCompanyProfileQueryService<CompanyProfileManagement> {
  constructor(
    @InjectRepository(CompanyProfileManagement)
    repository: Repository<CompanyProfileManagement>,
  ) {
    super(repository);
  }
}
