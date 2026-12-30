import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { CashflowVouchersManagementModule } from '../cashflow-vouchers-management.module';
import { AskCashflowDto } from '../dto/cashflow-question.dto';
import type { CashflowQuestionService } from '../services/cashflow-question.service';
import { CashflowQuestionController } from './cashflow-question.controller';

describe('CashflowQuestionController', () => {
  it('chuyển người hỏi và chi nhánh của header xuống service', async () => {
    const ask = jest.fn().mockResolvedValue({ type: 'NOT_FOUND' });
    const ctrl = new CashflowQuestionController({
      ask,
    } as unknown as CashflowQuestionService);
    await ctrl.ask({ question: '500.000' }, { user: { sub: 'u-1' } }, 'b-1');
    expect(ask).toHaveBeenCalledWith(
      { userId: 'u-1', branchId: 'b-1' },
      '500.000',
    );
  });

  it('câu hỏi trống hoặc quá 500 ký tự bị từ chối', () => {
    const errors = (question: unknown) =>
      validateSync(plainToInstance(AskCashflowDto, { question })).length;
    expect(errors('  ')).toBe(1);
    expect(errors('a'.repeat(501))).toBe(1);
    expect(errors(' 500.000 ')).toBe(0);
  });

  it('đã đăng ký trong module', () => {
    expect(
      Reflect.getMetadata('controllers', CashflowVouchersManagementModule),
    ).toContain(CashflowQuestionController);
  });
});
