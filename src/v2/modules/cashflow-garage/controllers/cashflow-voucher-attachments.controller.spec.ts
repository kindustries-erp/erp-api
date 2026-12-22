import { PATH_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CashflowVoucherAttachmentsController } from './cashflow-voucher-attachments.controller';

const proto =
  CashflowVoucherAttachmentsController.prototype as unknown as Record<
    string,
    object
  >;

describe('CashflowVoucherAttachmentsController', () => {
  const setup = () => {
    const files = {
      listForOwner: jest.fn().mockResolvedValue([]),
      uploadForOwner: jest.fn().mockResolvedValue([]),
      downloadUrlForOwner: jest.fn().mockResolvedValue({ url: 'u' }),
      deleteForOwner: jest.fn().mockResolvedValue({}),
    };
    return {
      files,
      ctl: new CashflowVoucherAttachmentsController(files as never),
    };
  };

  it('route lồng dưới phiếu thu chi', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, CashflowVoucherAttachmentsController),
    ).toBe('api/v2/cashflow-garage/vouchers/:id/attachments');
  });

  it('xem cần READ; tải lên và xóa cần UPDATE và có audit', () => {
    const expected: Record<string, ErpAction> = {
      list: ErpAction.READ,
      downloadUrl: ErpAction.READ,
      content: ErpAction.READ,
      upload: ErpAction.UPDATE,
      remove: ErpAction.UPDATE,
    };
    for (const [name, action] of Object.entries(expected)) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
        { resource: ErpResource.GARAGE_CASHFLOW, action },
      ]);
      const audited = Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[name]);
      if (action === ErpAction.READ) expect(audited).toBeUndefined();
      else expect(audited).toBeDefined();
    }
  });

  it('upload mặc định nhóm KHAC, owner GARAGE_CASHFLOW_VOUCHER, kèm user', async () => {
    const { ctl, files } = setup();
    await ctl.upload('v1', undefined as never, {}, { user: { sub: 'u1' } });
    expect(files.uploadForOwner).toHaveBeenCalledWith({
      ownerType: 'GARAGE_CASHFLOW_VOUCHER',
      ownerId: 'v1',
      files: [],
      category: 'KHAC',
      userId: 'u1',
    });
  });

  it('list, download-url (mặc định tải về), xóa đi qua owner của phiếu', async () => {
    const { ctl, files } = setup();
    await ctl.list('v1');
    await ctl.downloadUrl('v1', 'a1', {});
    await ctl.remove('v1', 'a1', {});
    expect(files.listForOwner).toHaveBeenCalledWith(
      'GARAGE_CASHFLOW_VOUCHER',
      'v1',
    );
    expect(files.downloadUrlForOwner).toHaveBeenCalledWith(
      'GARAGE_CASHFLOW_VOUCHER',
      'v1',
      'a1',
      false,
    );
    expect(files.deleteForOwner).toHaveBeenCalledWith(
      'GARAGE_CASHFLOW_VOUCHER',
      'v1',
      'a1',
      null,
    );
  });
});
