import { ForbiddenException } from '@nestjs/common';

import { CaseSettlementAccessService } from './case-settlement-access.service';

const caller = { userId: 'u', branchId: 'b', strictBranchId: 'b' };

function setup(granted: string[]) {
  const has = jest.fn(
    (_u: string, list: { resource: string; action: string }[]) =>
      Promise.resolve(
        list.every((p) =>
          granted.includes(`${p.resource}:${p.action}`.toUpperCase()),
        ),
      ),
  );
  const lines = {
    assertCanLink: jest.fn(() => Promise.resolve()),
    assertCanUnlink: jest.fn(() => Promise.resolve()),
  };
  const netoff = { assertVouchers: jest.fn(() => Promise.resolve()) };
  const service = new CaseSettlementAccessService(
    { hasAllPermissions: has } as never,
    { allowedSources: () => Promise.resolve(['BANK']) } as never,
    lines as never,
    netoff as never,
  );
  return { service, lines, netoff };
}
const statement = {
  debtId: 'd',
  payment: { kind: 'STATEMENT' as const, statementId: 'L', amount: 1 },
};
const invoices = [{ invoiceId: 'I', amount: 1 }];

describe('CaseSettlementAccessService', () => {
  it('mỗi bước cần đúng quyền của bước đó', async () => {
    const create = setup(['GARAGE_CASHFLOW:CREATE']);
    await create.service.assertSettle(caller, statement);
    expect(create.lines.assertCanLink).toHaveBeenCalledWith('u', null, 'L');
    await expect(
      create.service.assertSettle(caller, { ...statement, invoices }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      create.service.assertSettle(caller, {
        debtId: 'd',
        payment: { kind: 'VOUCHER', voucherId: 'v', statementId: 'L' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup(['GARAGE_DEBTS:UPDATE', 'INVOICES:READ']).service.assertSettle(
        caller,
        { debtId: 'd', invoices },
      ),
    ).resolves.toBeUndefined();
  });

  it('hủy phiếu cần quyền xóa; gỡ sao kê cần quyền sửa và quyền nguồn', async () => {
    const t = setup(['GARAGE_CASHFLOW:UPDATE']);
    await t.service.assertRelease(caller, { debtId: 'd', voucherId: 'v' });
    expect(t.lines.assertCanUnlink).toHaveBeenCalledWith('u', 'b', 'v');
    await expect(
      t.service.assertRelease(caller, {
        debtId: 'd',
        voucherId: 'v',
        cancelVoucher: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('canNet chỉ nuốt lỗi thiếu quyền', async () => {
    const t = setup([]);
    expect(await t.service.canNet(caller, ['L'])).toBe(true);
    t.netoff.assertVouchers.mockRejectedValueOnce(new ForbiddenException());
    expect(await t.service.canNet(caller, ['L'])).toBe(false);
    t.netoff.assertVouchers.mockRejectedValueOnce(new Error('db'));
    await expect(t.service.canNet(caller, ['L'])).rejects.toThrow('db');
  });
});
