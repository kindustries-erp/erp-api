import type { GarageVoucherManagementLinkService } from '../services/garage-voucher-management-link.service';
import { GarageManagementLinkController } from './garage-management-link.controller';

describe('GarageManagementLinkController', () => {
  const links = {
    link: jest.fn().mockResolvedValue('linked'),
    unlink: jest.fn().mockResolvedValue('unlinked'),
  };
  const controller = new GarageManagementLinkController(
    links as unknown as GarageVoucherManagementLinkService,
  );

  it('chuyển chi nhánh header, id phiếu, dòng tiền và thông tin lệnh xuống service', async () => {
    const req = { user: { sub: 'u1' } };
    const meta = {
      actorId: 'u1',
      idempotencyKey: 'k',
      dryRun: false,
      note: null,
    };
    await expect(
      controller.link(
        'g1',
        { managementVoucherId: 'm1', dryRun: true },
        'k',
        'b1',
        req,
      ),
    ).resolves.toBe('linked');
    expect(links.link).toHaveBeenCalledWith('b1', 'g1', 'm1', {
      ...meta,
      dryRun: true,
    });
    await expect(
      controller.unlink('g1', {}, 'k', undefined, req),
    ).resolves.toBe('unlinked');
    expect(links.unlink).toHaveBeenCalledWith(undefined, 'g1', meta);
  });
});
