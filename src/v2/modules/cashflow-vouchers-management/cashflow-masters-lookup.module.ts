import { Module } from '@nestjs/common';

import { CashflowMasterLookupService } from './services/cashflow-master-lookup.service';

/** Module lá: chỉ đọc, không kéo theo phần còn lại của dòng tiền. */
@Module({
  providers: [CashflowMasterLookupService],
  exports: [CashflowMasterLookupService],
})
export class CashflowMastersLookupModule {}
