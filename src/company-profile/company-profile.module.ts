import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyProfileManagementModule } from '@/v2/modules/company-profile-management';
import { CompanyProfileController } from './company-profile.controller';
import { CompanyProfileService } from './company-profile.service';
import { CompanyProfile } from './entities/company-profile.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([CompanyProfile]),
    CompanyProfileManagementModule,
  ],
  controllers: [CompanyProfileController],
  providers: [CompanyProfileService],
  exports: [CompanyProfileService],
})
export class CompanyProfileModule {}
