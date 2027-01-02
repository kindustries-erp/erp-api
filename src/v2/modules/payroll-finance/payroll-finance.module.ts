import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JournalEntriesFinanceModule } from '@/v2/modules/journal-entries-finance/journal-entries-finance.module';
import { MyPayslipsController } from './controllers/my-payslips.controller';
import { PayrollItemsController } from './controllers/payroll-items.controller';
import { PayrollPaymentsController } from './controllers/payroll-payments.controller';
import { PayrollProfilesController } from './controllers/payroll-profiles.controller';
import { PayrollRunsController } from './controllers/payroll-runs.controller';
import { PayrollSettingsController } from './controllers/payroll-settings.controller';
import { PayrollSlipsController } from './controllers/payroll-slips.controller';
import { PayrollItem } from './entities/payroll-item.entity';
import { PayrollPayment } from './entities/payroll-payment.entity';
import { PayrollProfile } from './entities/payroll-profile.entity';
import { PayrollRun, PayrollRunLine } from './entities/payroll-run.entity';
import { PayrollSetting } from './entities/payroll-setting.entity';
import { PayrollSlip } from './entities/payroll-slip.entity';
import { PayrollItemImportService } from './import/payroll-item-import.service';
import { PayrollProfileImportService } from './import/payroll-profile-import.service';
import { PayrollItemService } from './services/payroll-item.service';
import { PayrollPaymentService } from './services/payroll-payment.service';
import { PayrollProfileService } from './services/payroll-profile.service';
import { PayrollRunService } from './services/payroll-run.service';
import { PayrollSettingService } from './services/payroll-setting.service';
import { PayrollSheetService } from './services/payroll-sheet.service';
import { PayrollSlipService } from './services/payroll-slip.service';
import { PayrollSummaryService } from './services/payroll-summary.service';

/** Tính lương theo chi nhánh: hồ sơ lương, mức pháp định, khoản phát sinh, chốt kỳ. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      PayrollItem,
      PayrollPayment,
      PayrollProfile,
      PayrollRun,
      PayrollRunLine,
      PayrollSetting,
      PayrollSlip,
    ]),
    JournalEntriesFinanceModule,
  ],
  controllers: [
    MyPayslipsController,
    PayrollItemsController,
    PayrollPaymentsController,
    PayrollProfilesController,
    PayrollRunsController,
    PayrollSettingsController,
    PayrollSlipsController,
  ],
  providers: [
    PayrollItemImportService,
    PayrollItemService,
    PayrollPaymentService,
    PayrollProfileImportService,
    PayrollProfileService,
    PayrollRunService,
    PayrollSettingService,
    PayrollSheetService,
    PayrollSlipService,
    PayrollSummaryService,
  ],
  exports: [PayrollSheetService],
})
export class PayrollFinanceModule {}
