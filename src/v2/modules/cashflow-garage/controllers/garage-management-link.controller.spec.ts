import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import type { GarageManagementCandidatesService } from '../services/garage-management-candidates.service';
import type { GarageVoucherManagementLinkService } from '../services/garage-voucher-management-link.service';
import { GarageManagementLinkController } from './garage-management-link.controller';

describe('GarageManagementLinkController', () => {
  const links = {
    link: jest.fn().mockResolvedValue('linked'),
    unlink: jest.fn().mockResolvedValue('unlinked'),
  };
  const lines = {
    view: jest.fn().mockResolvedValue('view'),
    candidates: jest.fn().mockResolvedValue('candidates'),
    draftCandidates: jest.fn().mockResolvedValue('draft'),
    assertCanLink: jest.fn().mockResolvedValue(undefined),
    assertCanUnlink: jest.fn().mockResolvedValue(undefined),
  };
  const controller = new GarageManagementLinkController(
    links as unknown as GarageVoucherManagementLinkService,
    lines as unknown as GarageManagementCandidatesService,
  );

  beforeEach(() => jest.clearAllMocks());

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
  it('phiếu đang soạn: truyền người dùng, chi nhánh và số liệu phiếu', async () => {
    const query = { voucherType: 'RECEIPT' as const, amount: 5 };
    await expect(
      controller.draftCandidates(query, 'b1', { user: { sub: 'u1' } }),
    ).resolves.toBe('draft');
    expect(lines.draftCandidates).toHaveBeenCalledWith('u1', 'b1', query);
  });

  it('không có quyền xem nguồn của dòng tiền: không gắn, không gỡ', async () => {
    const req = { user: { sub: 'u1' } };
    lines.assertCanLink.mockRejectedValueOnce(new Error('403'));
    lines.assertCanUnlink.mockRejectedValueOnce(new Error('403'));
    await expect(
      controller.link('g1', { managementVoucherId: 'm1' }, 'k', 'b1', req),
    ).rejects.toThrow('403');
    await expect(controller.unlink('g1', {}, 'k', 'b1', req)).rejects.toThrow(
      '403',
    );
    expect(lines.assertCanLink).toHaveBeenCalledWith('u1', 'g1', 'm1');
    expect(lines.assertCanUnlink).toHaveBeenCalledWith('u1', 'b1', 'g1');
    expect(links.link).not.toHaveBeenCalled();
    expect(links.unlink).not.toHaveBeenCalled();
  });

  it('xem cần READ, tìm dòng cần UPDATE; truyền người dùng và chi nhánh', async () => {
    const req = { user: { sub: 'u1' } };
    await controller.view('g1', 'b1', req);
    await controller.candidates('g1', { search: 'x' }, 'b1', req);
    expect(lines.view).toHaveBeenCalledWith('u1', 'b1', 'g1');
    expect(lines.candidates).toHaveBeenCalledWith('u1', 'b1', 'g1', {
      search: 'x',
    });
    const proto = GarageManagementLinkController.prototype as unknown as Record<
      string,
      () => void
    >;
    const need = (method: string): unknown =>
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[method]);
    const garage = (action: ErpAction) => [
      { resource: ErpResource.GARAGE_CASHFLOW, action },
    ];
    expect(need('view')).toEqual(garage(ErpAction.READ));
    expect(need('candidates')).toEqual(garage(ErpAction.UPDATE));
  });
});
