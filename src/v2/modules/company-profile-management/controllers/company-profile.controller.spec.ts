import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import type { FilesService } from '@/files/files.service';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import type { CompanyProfileManagementService } from '../company-profile-management.service';
import {
  DOCUMENT_LOGO_UPLOAD,
  WEB_LOGO_UPLOAD,
} from '../helpers/company-logo-upload.helper';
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

    for (const handler of [
      CompanyProfileController.prototype.uploadLogo,
      CompanyProfileController.prototype.uploadDocumentLogo,
    ]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(
        CoreRbacGuard,
      );
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler)).toEqual([
        { resource: ErpResource.COMPANY_PROFILE, action: ErpAction.UPDATE },
      ]);
    }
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

  describe('uploadDocumentLogo()', () => {
    const file = (head: number[], mimetype = 'image/png') =>
      ({ mimetype, buffer: Buffer.from(head) }) as Express.Multer.File;
    const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1];
    const JPG = [0xff, 0xd8, 0xff, 0xe0];

    it.each([
      ['PNG', PNG],
      ['JPG', JPG],
    ])('nhận %s', async (_name, head) => {
      (filesService.upload as jest.Mock).mockResolvedValue({ id: 'doc-1' });
      const res = await controller.uploadDocumentLogo(file(head));
      expect(res.data.url).toBe('/api/v1/files/doc-1');
    });

    it('từ chối khi thiếu file, file rỗng hoặc WEBP đổi đuôi thành PNG', async () => {
      for (const bad of [
        undefined,
        file([]),
        file([...Buffer.from('RIFF0000WEBP')]),
      ]) {
        await expect(controller.uploadDocumentLogo(bad)).rejects.toThrow(
          BadRequestException,
        );
      }
      expect(filesService.upload).not.toHaveBeenCalled();
    });

    it('bộ lọc loại file: chứng từ chặn WEBP, SVG; web vẫn nhận', () => {
      const accepts = (options: typeof WEB_LOGO_UPLOAD, mimetype: string) => {
        const cb = jest.fn();
        options.fileFilter?.({}, { mimetype } as Express.Multer.File, cb);
        return cb.mock.calls[0][1] as boolean;
      };
      for (const type of ['image/webp', 'image/svg+xml']) {
        expect(accepts(DOCUMENT_LOGO_UPLOAD, type)).toBe(false);
        expect(accepts(WEB_LOGO_UPLOAD, type)).toBe(true);
      }
      expect(accepts(DOCUMENT_LOGO_UPLOAD, 'image/jpeg')).toBe(true);
      expect(accepts(WEB_LOGO_UPLOAD, 'application/pdf')).toBe(false);
    });
  });
});
