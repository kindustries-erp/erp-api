import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { RBAC_ANY_PERMISSIONS_KEY } from '../auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { ErpInvoicesCoreController } from './erp-invoices-core.controller';

describe('ErpInvoicesCoreController', () => {
  let controller: ErpInvoicesCoreController;
  const service = {
    syncFromPortal: jest.fn(),
    linkVouchersToInvoice: jest.fn(),
    removeVoucherFromInvoice: jest.fn(),
    getBulkNetOffs: jest.fn(),
    getSmartNetOffSuggestions: jest.fn(),
  } as any;
  const notificationsService = {
    createForUser: jest.fn(),
  } as any;
  const traceabilityService = {
    getInvoiceTraceabilityGraph: jest.fn(),
  } as any;
  const adjustmentService = {
    getAdjustmentReconciliation: jest.fn(),
    executeAdjustmentNetoff: jest.fn(),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ErpInvoicesCoreController(
      service,
      notificationsService,
      traceabilityService,
      adjustmentService,
    );
  });

  it('login GDT không trả token ra client, chỉ trả hasToken', async () => {
    service.loginPortalWithCaptcha = jest.fn(async () => ({
      success: true,
      token: 'secret-token',
      message: 'ok',
    }));

    const result = await controller.loginPortal({
      username: '0318334886',
      password: 'p',
      cvalue: 'ABC',
      ckey: 'k',
    } as any);

    expect(result).toEqual({ success: true, hasToken: true, message: 'ok' });
    expect(JSON.stringify(result)).not.toContain('secret-token');
  });

  it('sends notification when taxpayer mismatch happens', async () => {
    service.syncFromPortal.mockRejectedValue(
      new BadRequestException('GDT_TAXPAYER_MISMATCH'),
    );

    await expect(
      controller.syncPortal(
        {
          token: 'x',
          cookies: 'y',
          dateFrom: '2026-07-01',
          dateTo: '2026-07-01',
          type: 'purchase',
        },
        { user: { sub: 'user-1' } },
      ),
    ).rejects.toThrow('GDT_TAXPAYER_MISMATCH');

    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        type: 'ERROR',
        title: 'Không thể đồng bộ hóa đơn từ GDT',
      }),
    );
  });

  it('keeps token expired notification behavior', async () => {
    service.syncFromPortal.mockRejectedValue(new Error('GDT_TOKEN_EXPIRED'));

    await expect(
      controller.syncPortal(
        {
          token: 'x',
          cookies: 'y',
          dateFrom: '2026-07-01',
          dateTo: '2026-07-01',
          type: 'purchase',
        },
        { user: { sub: 'user-2' } },
      ),
    ).rejects.toThrow('GDT_TOKEN_EXPIRED');

    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'user-2',
      expect.objectContaining({
        type: 'ERROR',
        title: 'Token GDT hết hạn',
      }),
    );
  });

  it('rejects linkVouchers and removeVoucherLink with 409 (V1 frozen)', () => {
    expect(() => controller.linkVouchers()).toThrow(ConflictException);
    expect(() => controller.removeVoucherLink()).toThrow(ConflictException);
    expect(service.linkVouchersToInvoice).not.toHaveBeenCalled();
    expect(service.removeVoucherFromInvoice).not.toHaveBeenCalled();
  });

  it('delegates getSmartNetOffSuggestions endpoint to service.getSmartNetOffSuggestions', async () => {
    const mockSuggestions = {
      'inv-1': [
        {
          bankTransactionId: 'txn-1',
          confidenceScore: 0.95,
          confidenceLevel: 'HIGH',
        },
      ],
    };
    service.getSmartNetOffSuggestions.mockResolvedValue(mockSuggestions);

    const result = await controller.getSmartNetOffSuggestions(['inv-1']);

    expect(service.getSmartNetOffSuggestions).toHaveBeenCalledWith(['inv-1']);
    expect(result).toEqual(mockSuggestions);
  });

  it('delegates getBulkNetOffs endpoint to service.getBulkNetOffs', async () => {
    const mockBulkNetOffs = [
      { invoiceId: 'inv-1', bankTransactionId: 'txn-1', netOffAmount: 100 },
    ];
    service.getBulkNetOffs.mockResolvedValue(mockBulkNetOffs);

    const result = await controller.getBulkNetOffs(['inv-1']);

    expect(service.getBulkNetOffs).toHaveBeenCalledWith(['inv-1']);
    expect(result).toEqual(mockBulkNetOffs);
  });

  it.each(['bulkImportBuyer', 'bulkImportSeller'] as const)(
    '%s yêu cầu quyền sửa hoặc tạo hóa đơn',
    (method) => {
      const perms = Reflect.getMetadata(
        RBAC_ANY_PERMISSIONS_KEY,
        ErpInvoicesCoreController.prototype[method],
      );
      expect(perms).toEqual([
        { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
        { resource: ErpResource.INVOICES, action: ErpAction.CREATE },
      ]);
    },
  );
});
