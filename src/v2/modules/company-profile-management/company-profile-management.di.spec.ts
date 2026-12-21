import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { FilesService } from '@/files/files.service';
import { RbacAccessService } from '@/v2/core/platform/rbac';
import { CompanyProfileManagementService } from './company-profile-management.service';
import { CompanyProfileController } from './controllers/company-profile.controller';
import { CompanyProfileManagement } from './entities/company-profile-management.entity';
import { CompanyProfileCommandService } from './services/company-profile-command.service';
import { CompanyProfileQueryService } from './services/company-profile-query.service';

describe('CompanyProfileManagement DI', () => {
  it('khởi tạo toàn bộ provider và controller không lỗi DI', async () => {
    const mod = await Test.createTestingModule({
      controllers: [CompanyProfileController],
      providers: [
        CompanyProfileQueryService,
        CompanyProfileCommandService,
        CompanyProfileManagementService,
        {
          provide: getRepositoryToken(CompanyProfileManagement),
          useValue: { target: CompanyProfileManagement },
        },
        {
          provide: getRepositoryToken(CompanyProfile),
          useValue: { target: CompanyProfile },
        },
        { provide: getDataSourceToken(), useValue: { transaction: jest.fn() } },
        { provide: FilesService, useValue: { upload: jest.fn() } },
        { provide: RbacAccessService, useValue: { hasPermission: jest.fn() } },
      ],
    }).compile();

    expect(mod.get(CompanyProfileManagementService)).toBeDefined();
    expect(mod.get(CompanyProfileController)).toBeDefined();
  });
});
