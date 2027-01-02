import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PayrollFinanceModule } from '@/v2/modules/payroll-finance';
import { SocialInsuranceController } from './controllers/social-insurance.controller';
import { SocialInsuranceCode } from './entities/social-insurance-code.entity';
import { SocialInsuranceStatement } from './entities/social-insurance-statement.entity';
import { C12ImportService } from './import/c12-import.service';
import { SocialInsuranceService } from './services/social-insurance.service';

/** Đóng BHXH theo chi nhánh: số lấy từ bảng lương, đối soát với C12. */
@Module({
  imports: [
    TypeOrmModule.forFeature([SocialInsuranceCode, SocialInsuranceStatement]),
    PayrollFinanceModule,
  ],
  controllers: [SocialInsuranceController],
  providers: [C12ImportService, SocialInsuranceService],
})
export class SocialInsuranceFinanceModule {}
