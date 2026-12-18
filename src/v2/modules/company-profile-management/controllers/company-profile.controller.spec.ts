import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import type { FilesService } from '@/files/files.service';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import type { CompanyProfileManagementService } from '../company-profile-management.service';
import { CompanyProfileController } from './company-profile.controller';

describe('CompanyProfileController', () => {
  const service = {
    getProfile: jest.fn(),
    updateProfile: jest.fn(),
  } as unknown as CompanyProfileManagementService;
  const filesService = {
    upload: jest.fn(),
  } as unknown as FilesService;

  const controller = new CompanyProfileController(service, filesService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('gắn JwtAuthGuard ở cấp controller và CoreRbacGuard + COMPANY_PROFILE:UPDATE cho PATCH và POST logo', () => {
    const classGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CompanyProfileController,
    );
    expect(classGuards).toContain(JwtAuthGuard);

    const patchGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CompanyProfileController.prototype.updateProfile,
    );
    expect(patchGuards).toContain(CoreRbacGuard);
    expect(
      Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        CompanyProfileController.prototype.updateProfile,
      ),
    ).toEqual([
      { resource: ErpResource.COMPANY_PROFILE, action: ErpAction.UPDATE },
    ]);

    const logoGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CompanyProfileController.prototype.uploadLogo,
    );
    expect(logoGuards).toContain(CoreRbacGuard);
    expect(
      Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        CompanyProfileController.prototype.uploadLogo,
      ),
    ).toEqual([
      { resource: ErpResource.COMPANY_PROFILE, action: ErpAction.UPDATE },
    ]);
  });

  it('getProfile() trả về { message, data }', async () => {
    (service.getProfile as jest.Mock).mockResolvedValue({
      id: '1',
      companyName: 'Greenway',
      shortName: 'GW',
    });

    const res = await controller.getProfile();
    expect(res.data).toEqual({
      id: '1',
      companyName: 'Greenway',
      shortName: 'GW',
    });
  });

  it('uploadLogo() từ chối khi thiếu file và trả url chuẩn khi hợp lệ', async () => {
    await expect(controller.uploadLogo(undefined)).rejects.toThrow(
      BadRequestException,
    );

    (filesService.upload as jest.Mock).mockResolvedValue({ id: 'file-123' });
    const res = await controller.uploadLogo({
      originalname: 'logo.png',
      mimetype: 'image/png',
      size: 1024,
      buffer: Buffer.from('png'),
    } as Express.Multer.File);

    expect(res.data).toEqual({
      fileId: 'file-123',
      url: '/api/v1/files/file-123',
    });
  });
});
