import { BadRequestException } from '@nestjs/common';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { DebtsExcessGarageController } from './debts-excess-garage.controller';

describe('DebtsExcessGarageController', () => {
  const excess = { findCases: jest.fn().mockResolvedValue({ items: [] }) };
  const controller = new DebtsExcessGarageController(excess as never);

  beforeEach(() => excess.findCases.mockClear());

  it('yêu cầu GARAGE_DEBTS:READ', () => {
    const proto = DebtsExcessGarageController.prototype as unknown as Record<
      string,
      () => void
    >;
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto.excessCases),
    ).toEqual([{ resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ }]);
  });

  it.each(['x', 'toString', ''])('kind lạ "%s" -> 400', (kind) => {
    expect(() => controller.excessCases(kind, {}, 'b1')).toThrow(
      BadRequestException,
    );
    expect(excess.findCases).not.toHaveBeenCalled();
  });

  it('kind đúng: giữ chi nhánh, đổi date_from/date_to', async () => {
    await controller.excessCases(
      'supplier-excess',
      { page: 2, search: 'PS', date_from: '2026-08-01' },
      'b1',
    );
    expect(excess.findCases).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'supplier-excess',
        branchId: 'b1',
        page: 2,
        search: 'PS',
        dateFrom: '2026-08-01',
      }),
    );
  });
});
