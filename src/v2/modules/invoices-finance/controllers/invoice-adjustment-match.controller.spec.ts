import { MODULE_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  CancelAdjustmentMatchDto,
  MatchAdjustmentsDto,
} from '../dto/invoice-adjustment-match.dto';
import { FinanceInvoicesModule } from '../invoices-finance.module';
import { FinanceInvoiceController } from './finance-invoice.controller';
import { InvoiceAdjustmentMatchController } from './invoice-adjustment-match.controller';

const ID = '11111111-1111-4111-8111-111111111111';

describe('InvoiceAdjustmentMatchController', () => {
  const flow = { match: jest.fn(), cancel: jest.fn() };
  const ctrl = new InvoiceAdjustmentMatchController({} as any, flow as any);
  const need = (action: ErpAction) => [
    { resource: ErpResource.INVOICES, action },
  ];

  it('đọc cần quyền xem, ghép và bỏ ghép cần quyền sửa hóa đơn', () => {
    const of = (handler: unknown) =>
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler as object);
    expect(of(ctrl.suggestions)).toEqual(need(ErpAction.READ));
    expect(of(ctrl.candidates)).toEqual(need(ErpAction.READ));
    expect(of(ctrl.match)).toEqual(need(ErpAction.UPDATE));
    expect(of(ctrl.cancel)).toEqual(need(ErpAction.UPDATE));
  });

  it('đăng ký trước `invoices/:id`', () => {
    const controllers: unknown[] = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      FinanceInvoicesModule,
    );
    expect(controllers.indexOf(InvoiceAdjustmentMatchController)).toBeLessThan(
      controllers.indexOf(FinanceInvoiceController),
    );
  });

  it('chuyển khóa chống trùng và người dùng xuống flow', async () => {
    await ctrl.match({ pairs: [], dryRun: true }, 'k1', { user: { sub: 'u' } });
    expect(flow.match).toHaveBeenCalledWith([], {
      actorId: 'u',
      idempotencyKey: 'k1',
      dryRun: true,
      note: null,
    });
  });

  it('giới hạn 1 đến 200 cặp và bỏ ghép phải có lý do', () => {
    const errors = (count: number) =>
      validateSync(
        plainToInstance(MatchAdjustmentsDto, {
          pairs: Array.from({ length: count }, () => ({
            adjustingInvoiceId: ID,
            originalInvoiceId: ID,
          })),
        }),
      ).length;
    expect([errors(0), errors(1), errors(200), errors(201)]).toEqual([
      1, 0, 0, 1,
    ]);
    const cancel = (reason: string) =>
      validateSync(plainToInstance(CancelAdjustmentMatchDto, { reason }));
    expect(cancel('   ')).toHaveLength(1);
    expect(cancel('ghép nhầm')).toHaveLength(0);
  });
});
