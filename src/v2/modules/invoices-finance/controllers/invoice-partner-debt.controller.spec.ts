import { BadRequestException } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { QueryInvoicePartnerDebtDto } from '../dto/invoice-partner-debt.dto';
import { FinanceInvoicesModule } from '../invoices-finance.module';
import { FinanceInvoiceController } from './finance-invoice.controller';
import { InvoicePartnerDebtController } from './invoice-partner-debt.controller';

describe('InvoicePartnerDebtController', () => {
  const debts = { analyze: jest.fn() };
  const ctrl = new InvoicePartnerDebtController(debts as any);

  it('cần quyền đọc hóa đơn và đăng ký trước `invoices/:id`', () => {
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl.analyze)).toEqual([
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
    const controllers: unknown[] = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      FinanceInvoicesModule,
    );
    const index = controllers.indexOf(InvoicePartnerDebtController);
    expect(index).toBeGreaterThan(-1);
    expect(index).toBeLessThan(controllers.indexOf(FinanceInvoiceController));
  });

  it('thiếu MST hoặc chiều thì không truy vấn', () => {
    expect(() =>
      ctrl.analyze({ direction: 'OUT', partner_tax_code: '  ' }, undefined),
    ).toThrow(BadRequestException);
    expect(debts.analyze).not.toHaveBeenCalled();
    const errors = validateSync(
      plainToInstance(QueryInvoicePartnerDebtDto, { direction: 'ALL' }),
    );
    expect(errors.map((e) => e.property).sort()).toEqual([
      'direction',
      'partner_tax_code',
    ]);
  });
});
