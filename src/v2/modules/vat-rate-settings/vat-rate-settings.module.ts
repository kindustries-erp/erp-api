import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VatRateSettingsController } from './controllers/vat-rate-settings.controller';
import { VatRateSetting } from './entities/vat-rate-setting.entity';
import { VatRateSettingsService } from './vat-rate-settings.service';

/**
 * Thuế suất VAT mặc định theo ngày hiệu lực. Nơi tính tiền đọc qua `findDefaultVatRate(manager, ngày)`
 * trong transaction của mình, không cần import module này.
 */
@Module({
  imports: [TypeOrmModule.forFeature([VatRateSetting])],
  controllers: [VatRateSettingsController],
  providers: [VatRateSettingsService],
})
export class VatRateSettingsModule {}
