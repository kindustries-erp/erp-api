import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PayrollItemsController } from './controllers/payroll-items.controller';
import { PayrollProfilesController } from './controllers/payroll-profiles.controller';
import { PayrollRunsController } from './controllers/payroll-runs.controller';
import { PayrollSettingsController } from './controllers/payroll-settings.controller';
import { PayrollItem } from './entities/payroll-item.entity';
import { PayrollProfile } from './entities/payroll-profile.entity';
import { PayrollRun, PayrollRunLine } from './entities/payroll-run.entity';
import { PayrollSetting } from './entities/payroll-setting.entity';
import { PayrollItemImportService } from './import/payroll-item-import.service';
import { PayrollProfileImportService } from './import/payroll-profile-import.service';
import { PayrollItemService } from './services/payroll-item.service';
import { PayrollProfileService } from './services/payroll-profile.service';
import { PayrollRunService } from './services/payroll-run.service';
import { PayrollSettingService } from './services/payroll-setting.service';
import { PayrollSheetService } from './services/payroll-sheet.service';

/** Tính lương theo chi nhánh: hồ sơ lương, mức pháp định, khoản phát sinh, chốt kỳ. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      PayrollItem,
      PayrollProfile,
      PayrollRun,
      PayrollRunLine,
      PayrollSetting,
    ]),
  ],
  controllers: [
    PayrollItemsController,
    PayrollProfilesController,
    PayrollRunsController,
    PayrollSettingsController,
  ],
  providers: [
    PayrollItemImportService,
    PayrollItemService,
    PayrollProfileImportService,
    PayrollProfileService,
    PayrollRunService,
    PayrollSettingService,
    PayrollSheetService,
  ],
})
export class PayrollFinanceModule {}
