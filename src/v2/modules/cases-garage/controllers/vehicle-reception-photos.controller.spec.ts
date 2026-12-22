import { BadRequestException } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { VehicleReceptionPhotoService } from '../services/vehicle-reception-photo.service';
import {
  VehicleReceptionPhotosController,
  photoFileFilter,
} from './vehicle-reception-photos.controller';

const proto = VehicleReceptionPhotosController.prototype as unknown as Record<
  string,
  object
>;

const runFilter = (name: string) => {
  const cb = jest.fn();
  photoFileFilter(null, { originalname: name }, cb);
  return cb.mock.calls[0] as [Error | null, boolean];
};

describe('VehicleReceptionPhotosController', () => {
  it('route lồng dưới phiếu', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, VehicleReceptionPhotosController),
    ).toBe('api/v2/cases-garage/receptions/:id/photos');
  });

  it('xem ảnh cần READ; tải lên và xóa cần UPDATE và có audit', () => {
    const expected: Record<string, ErpAction> = {
      upload: ErpAction.UPDATE,
      remove: ErpAction.UPDATE,
      downloadUrl: ErpAction.READ,
      content: ErpAction.READ,
    };
    for (const [name, action] of Object.entries(expected)) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
        { resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS, action },
      ]);
      const audited = Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[name]);
      if (action === ErpAction.READ) expect(audited).toBeUndefined();
      else expect(audited).toBeDefined();
    }
  });

  it('photoFileFilter nhận jpg/png/webp, chặn pdf và file không đuôi', () => {
    expect(runFilter('a.JPG')).toEqual([null, true]);
    expect(runFilter('b.webp')).toEqual([null, true]);
    const [err, ok] = runFilter('c.pdf');
    expect(ok).toBe(false);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(runFilter('noext')[1]).toBe(false);
  });

  it('upload không có file thì truyền mảng rỗng, kèm actor', async () => {
    const photos = {
      upload: jest.fn().mockResolvedValue({}),
    } as unknown as VehicleReceptionPhotoService;
    const body = { stage: 'RECEPTION', angle: 'FRONT_LEFT' } as never;
    await new VehicleReceptionPhotosController(photos).upload(
      'r1',
      undefined as never,
      body,
      { user: { sub: 'user-1' } },
    );
    expect(photos.upload).toHaveBeenCalledWith('r1', [], body, 'user-1');
  });

  it('downloadUrl mặc định inline', async () => {
    const photos = {
      downloadUrl: jest.fn().mockResolvedValue({}),
    } as unknown as VehicleReceptionPhotoService;
    await new VehicleReceptionPhotosController(photos).downloadUrl('r1', 'p1');
    expect(photos.downloadUrl).toHaveBeenCalledWith('r1', 'p1', true);
  });
});
