import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  ReleaseDebtDto,
  SettleDebtDto,
} from '../dto/case-settlement-request.dto';
import { CaseSettlementController } from './case-settlement.controller';

const ID = '11111111-1111-4111-8111-111111111111';
const invalid = (dto: new () => object, body: object) =>
  validateSync(plainToInstance(dto, body)).map((e) => e.property);

describe('CaseSettlementController', () => {
  it('cần quyền xem công nợ garage và đã khai phạm vi chi nhánh', () => {
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, CaseSettlementController),
    ).toEqual([{ resource: ErpResource.GARAGE_DEBTS, action: ErpAction.READ }]);
    expect(
      Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, CaseSettlementController),
    ).toEqual({});
  });

  it.each([
    ['sao kê', { kind: 'STATEMENT', statementId: ID, amount: 1 }, true],
    ['sao kê thiếu dòng', { kind: 'STATEMENT', amount: 1 }, false],
    ['sao kê số 0', { kind: 'STATEMENT', statementId: ID, amount: 0 }, false],
    ['tiền mặt', { kind: 'CASH', amount: 1, transDate: '2026-12-28' }, true],
    ['tiền mặt thiếu ngày', { kind: 'CASH', amount: 1 }, false],
    ['phiếu đã có', { kind: 'VOUCHER', voucherId: ID, statementId: ID }, true],
    ['phiếu đã có thiếu sao kê', { kind: 'VOUCHER', voucherId: ID }, false],
    ['kiểu lạ', { kind: 'OTHER', amount: 1 }, false],
  ])('kiểm phần tiền: %s', (_name, payment, ok) => {
    expect(invalid(SettleDebtDto, { debtId: ID, payment })).toEqual(
      ok ? [] : ['payment'],
    );
  });

  it('kiểm hóa đơn và lệnh gỡ', () => {
    const line = { invoiceId: ID, amount: 5 };
    expect(invalid(SettleDebtDto, { debtId: ID, invoices: [line] })).toEqual(
      [],
    );
    expect(
      invalid(SettleDebtDto, { debtId: ID, invoices: [line, line] }),
    ).toEqual(['invoices']);
    expect(
      invalid(ReleaseDebtDto, { debtId: ID, allocationIds: ['x'] }),
    ).toEqual(['allocationIds']);
    expect(
      invalid(ReleaseDebtDto, {
        debtId: ID,
        voucherId: ID,
        cancelVoucher: true,
      }),
    ).toEqual([]);
  });
});
