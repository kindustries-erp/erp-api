import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JournalEntriesFinanceModule } from '@/v2/modules/journal-entries-finance/journal-entries-finance.module';
import { AssetCategoriesController } from './controllers/asset-categories.controller';
import { AssetCountsController } from './controllers/asset-counts.controller';
import { AssetMovementsController } from './controllers/asset-movements.controller';
import { AssetRunsController } from './controllers/asset-runs.controller';
import { FixedAssetsController } from './controllers/fixed-assets.controller';
import { OpeningAssetsController } from './controllers/opening-assets.controller';
import { FixedAsset } from './entities/fixed-asset.entity';
import { FixedAssetAllocation } from './entities/fixed-asset-allocation.entity';
import { FixedAssetCategory } from './entities/fixed-asset-category.entity';
import {
  FixedAssetCount,
  FixedAssetCountLine,
} from './entities/fixed-asset-count.entity';
import { FixedAssetEvent } from './entities/fixed-asset-event.entity';
import { FixedAssetMovement } from './entities/fixed-asset-movement.entity';
import {
  FixedAssetRun,
  FixedAssetRunLine,
} from './entities/fixed-asset-run.entity';
import { AssetCategoryService } from './services/asset-category.service';
import { AssetCountService } from './services/asset-count.service';
import { AssetMovementQueryService } from './services/asset-movement-query.service';
import { AssetMovementService } from './services/asset-movement.service';
import { AssetReportService } from './services/asset-report.service';
import { AssetRunQueryService } from './services/asset-run-query.service';
import { AssetRunService } from './services/asset-run.service';
import { FixedAssetCommandService } from './services/fixed-asset-command.service';
import { FixedAssetQueryService } from './services/fixed-asset-query.service';
import { OpeningAssetService } from './services/opening-asset.service';

/** Tài sản cố định và công cụ dụng cụ: sổ tài sản, khấu hao hằng tháng, biến động, kiểm kê, báo cáo. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      FixedAsset,
      FixedAssetAllocation,
      FixedAssetCategory,
      FixedAssetCount,
      FixedAssetCountLine,
      FixedAssetEvent,
      FixedAssetMovement,
      FixedAssetRun,
      FixedAssetRunLine,
    ]),
    JournalEntriesFinanceModule,
  ],
  controllers: [
    AssetCategoriesController,
    OpeningAssetsController,
    FixedAssetsController,
    AssetMovementsController,
    AssetCountsController,
    AssetRunsController,
  ],
  providers: [
    AssetCategoryService,
    AssetCountService,
    AssetMovementQueryService,
    AssetMovementService,
    AssetReportService,
    AssetRunQueryService,
    AssetRunService,
    FixedAssetCommandService,
    FixedAssetQueryService,
    OpeningAssetService,
  ],
})
export class FixedAssetsFinanceModule {}
