import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GARAGE_OPEX_PROJECTOR } from '@/kgara-api-core/hub/opex-projector.port';
import { OperatingExpensesGarageExportController } from './controllers/operating-expenses-garage-export.controller';
import { OperatingExpensesGarageController } from './controllers/operating-expenses-garage.controller';
import { OperatingExpenseGarage } from './entities/operating-expense-garage.entity';
import { OperatingExpensesGarageService } from './operating-expenses-garage.service';
import { OperatingExpenseGarageProjectorService } from './services/operating-expense-garage-projector.service';
import { OperatingExpenseGarageExportService } from './services/operating-expense-garage-export.service';
import { OperatingExpenseGarageCommandService } from './services/operating-expense-garage-command.service';
import { OperatingExpenseGarageQueryService } from './services/operating-expense-garage-query.service';
import { OperatingExpenseGarageRecurrenceService } from './services/operating-expense-garage-recurrence.service';

/**
 * Chi phí vận hành garage V2 (`/api/v2/operating-expenses-garage`, bảng `operating_expenses_garage`).
 * Giai đoạn kiểm thử: V1 (`kgara_operating_expenses`) vẫn là nơi nhập, dữ liệu chiếu một chiều V1 → V2.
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
    OperatingExpenseGarageProjectorService,
    OperatingExpenseGarageExportService,
    OperatingExpensesGarageService,
    // V1 (`garage-opex.service`) tìm cổng này qua ModuleRef sau khi ghi opex
    {
      provide: GARAGE_OPEX_PROJECTOR,
      useExisting: OperatingExpenseGarageProjectorService,
    },
  ],
  exports: [
    OperatingExpensesGarageService,
    OperatingExpenseGarageProjectorService,
  ],
})
export class OperatingExpensesGarageModule {}
