import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  AllocateDebtInvoicesDto,
  ReverseDebtInvoicesDto,
} from '../dto/debt-invoices-request.dto';
import { DebtInvoicesGarageController } from './debt-invoices-garage.controller';

const ID = '11111111-1111-4111-8111-111111111111';
const permissions = (method: string): unknown =>
  Reflect.getMetadata(
    RBAC_PERMISSIONS_KEY,
    Object.getOwnPropertyDescriptor(
      DebtInvoicesGarageController.prototype,
      method,
    )!.value as object,
  );
const invalid = (dto: new () => object, body: object) =>
  validateSync(plainToInstance(dto, body)).map((e) => e.property);

describe('DebtInvoicesGarageController', () => {
  it.each([
    ['forCase', ErpAction.READ],
    ['candidates', ErpAction.UPDATE],
    ['allocate', ErpAction.UPDATE],
    ['reverse', ErpAction.UPDATE],
  ])('%s cần quyền công nợ garage và xem hóa đơn', (method, action) => {
    expect(permissions(method)).toEqual([
      { resource: ErpResource.GARAGE_DEBTS, action },
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
  });

  it('đã khai phạm vi chi nhánh', () => {
    expect(
      Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, DebtInvoicesGarageController),
    ).toEqual({});
  });

  it('kiểm đầu vào của lệnh cấn và gỡ', () => {
    const line = { invoiceId: ID, debtId: ID, amount: 1.25 };
    const lines = (over: object) => ({ lines: [{ ...line, ...over }] });
    expect(invalid(AllocateDebtInvoicesDto, lines({}))).toEqual([]);
    expect(invalid(AllocateDebtInvoicesDto, { lines: [] })).toEqual(['lines']);
    for (const amount of [0, -1, 1.234, 'x']) {
      expect(invalid(AllocateDebtInvoicesDto, lines({ amount }))).toEqual([
        'lines',
      ]);
    }
    expect(invalid(ReverseDebtInvoicesDto, { allocationIds: [ID] })).toEqual(
      [],
    );
    expect(invalid(ReverseDebtInvoicesDto, { allocationIds: ['a'] })).toEqual([
      'allocationIds',
    ]);
  });
});
