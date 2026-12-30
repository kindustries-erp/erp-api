import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { CashflowGarageModule } from '@/v2/modules/cashflow-garage/cashflow-garage.module';
import { DebtDiagnosisGarageController } from './controllers/debt-diagnosis-garage.controller';
import { DebtDiagnosisReceiptsController } from './controllers/debt-diagnosis-receipts.controller';
import { DebtDiagnosisGarageService } from './debt-diagnosis-garage.service';
import { DebtDiagnosisConfirmationGarage } from './entities/debt-diagnosis-confirmation-garage.entity';
import { DebtDiagnosisConfirmationService } from './services/debt-diagnosis-confirmation.service';
import { DebtDiagnosisReaderService } from './services/debt-diagnosis-reader.service';
import { DebtDiagnosisReceiptService } from './services/debt-diagnosis-receipt.service';

/** Chat tra cứu vì sao khách garage còn công nợ: hóa đơn, phiếu thu, sao kê. */
@Module({
  imports: [
    TypeOrmModule.forFeature([DebtDiagnosisConfirmationGarage]),
    CasesGarageModule,
    CashflowGarageModule,
  ],
  controllers: [DebtDiagnosisGarageController, DebtDiagnosisReceiptsController],
  providers: [
    DebtDiagnosisGarageService,
    DebtDiagnosisReaderService,
    DebtDiagnosisConfirmationService,
    DebtDiagnosisReceiptService,
  ],
})
export class DebtDiagnosisGarageModule {}
