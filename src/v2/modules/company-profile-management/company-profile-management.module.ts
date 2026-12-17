import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { FilesModule } from '@/files/files.module';
import { CompanyProfileManagementService } from './company-profile-management.service';
import { CompanyProfileController } from './controllers/company-profile.controller';
import { CompanyProfileManagement } from './entities/company-profile-management.entity';
import { CompanyProfileCommandService } from './services/company-profile-command.service';
import { CompanyProfileQueryService } from './services/company-profile-query.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([CompanyProfileManagement, CompanyProfile]),
    FilesModule,
  ],
  controllers: [CompanyProfileController],
  providers: [
    CompanyProfileQueryService,
    CompanyProfileCommandService,
    CompanyProfileManagementService,
  ],
  exports: [CompanyProfileManagementService],
})
export class CompanyProfileManagementModule {}
