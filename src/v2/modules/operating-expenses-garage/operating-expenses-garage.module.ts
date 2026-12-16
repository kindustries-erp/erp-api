import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OperatingExpensesGarageExportController } from './controllers/operating-expenses-garage-export.controller';
import { OperatingExpensesGarageController } from './controllers/operating-expenses-garage.controller';
import { OperatingExpenseGarage } from './entities/operating-expense-garage.entity';
import { OperatingExpensesGarageService } from './operating-expenses-garage.service';
import { OperatingExpenseGarageExportService } from './services/operating-expense-garage-export.service';
import { OperatingExpenseGarageCommandService } from './services/operating-expense-garage-command.service';
import { OperatingExpenseGarageQueryService } from './services/operating-expense-garage-query.service';
import { OperatingExpenseGarageRecurrenceService } from './services/operating-expense-garage-recurrence.service';

/**
 * Chi phí vận hành garage V2 (`/api/v2/operating-expenses-garage`, bảng `operating_expenses_garage`).
 * Dữ liệu riêng của V2: nhập tay, lặp theo kỳ, hoặc sinh từ phiếu chi V2. Không đồng bộ với opex V1.
 */
@Module({
  imports: [TypeOrmModule.forFeature([OperatingExpenseGarage])],
  controllers: [
    OperatingExpensesGarageExportController,
    OperatingExpensesGarageController,
  ],
  providers: [
    OperatingExpenseGarageQueryService,
    OperatingExpenseGarageCommandService,
    OperatingExpenseGarageRecurrenceService,
    OperatingExpenseGarageExportService,
    OperatingExpensesGarageService,
  ],
  exports: [OperatingExpensesGarageService],
})
export class OperatingExpensesGarageModule {}
