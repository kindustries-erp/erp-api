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

  it('chuyển chi nhánh header, id phiếu, dòng tiền xuống service', async () => {
    await expect(
      controller.link('g1', { managementVoucherId: 'm1' }, 'b1'),
    ).resolves.toBe('linked');
    expect(links.link).toHaveBeenCalledWith('b1', 'g1', 'm1');
    await expect(controller.unlink('g1', undefined)).resolves.toBe('unlinked');
    expect(links.unlink).toHaveBeenCalledWith(undefined, 'g1');
  });
});
