import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChartOfAccount } from './entities/chart-of-account.entity';
import { ChartOfAccountController } from './controllers/chart-of-account.controller';
import { ChartOfAccountsManagementService } from './chart-of-accounts-management.service';
import { ChartOfAccountCommandService } from './services/chart-of-account-command.service';
import { ChartOfAccountDimensionService } from './services/chart-of-account-dimension.service';
import { ChartOfAccountQueryService } from './services/chart-of-account-query.service';
import { LegacyChartOfAccountMirrorService } from './legacy/legacy-chart-of-account-mirror.service';
import { CashflowMastersLookupModule } from '@/v2/modules/cashflow-vouchers-management/cashflow-masters-lookup.module';

/** Module chart-of-accounts-management ghép lõi họ chart-of-accounts-core: entity và DTO kế thừa lõi (lõi base không có module riêng). */
@Module({
  imports: [
    TypeOrmModule.forFeature([ChartOfAccount]),
    CashflowMastersLookupModule,
  ],
  controllers: [ChartOfAccountController],
  providers: [
    ChartOfAccountsManagementService,
    ChartOfAccountQueryService,
    ChartOfAccountCommandService,
    ChartOfAccountDimensionService,
    LegacyChartOfAccountMirrorService,
  ],
  exports: [ChartOfAccountsManagementService],
})
export class ChartOfAccountsManagementModule {}
