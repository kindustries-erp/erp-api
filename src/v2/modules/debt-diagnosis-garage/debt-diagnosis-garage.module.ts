import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DebtDiagnosisGarageController } from './controllers/debt-diagnosis-garage.controller';
import { DebtDiagnosisGarageService } from './debt-diagnosis-garage.service';
import { DebtDiagnosisConfirmationGarage } from './entities/debt-diagnosis-confirmation-garage.entity';
import { DebtDiagnosisConfirmationService } from './services/debt-diagnosis-confirmation.service';
import { DebtDiagnosisReaderService } from './services/debt-diagnosis-reader.service';

/** Chat tra cứu vì sao khách garage còn công nợ: hóa đơn, phiếu thu, sao kê. */
@Module({
  imports: [TypeOrmModule.forFeature([DebtDiagnosisConfirmationGarage])],
  controllers: [DebtDiagnosisGarageController],
  providers: [
    DebtDiagnosisGarageService,
    DebtDiagnosisReaderService,
    DebtDiagnosisConfirmationService,
  ],
})
export class DebtDiagnosisGarageModule {}
