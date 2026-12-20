import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GarageItem } from './entities/garage-item.entity';
import { GarageItemGroup } from './entities/garage-item-group.entity';
import { GarageItemController } from './controllers/garage-item.controller';
import { GarageItemGroupController } from './controllers/garage-item-group.controller';
import { ItemsGarageService } from './items-garage.service';
import { GARAGE_ITEM_CATALOG } from './items-garage.tokens';
import { GarageItemCommandService } from './services/garage-item-command.service';
import { GarageItemGroupService } from './services/garage-item-group.service';
import { GarageItemMatchService } from './services/garage-item-match.service';
import { GarageLineItemResolver } from './services/garage-line-item-resolver.service';
import { GarageItemQueryService } from './services/garage-item-query.service';

@Module({
  imports: [TypeOrmModule.forFeature([GarageItem, GarageItemGroup])],
  // Nhóm hàng đứng trước: `groups` không được rơi vào `:id` của mã hàng.
  controllers: [GarageItemGroupController, GarageItemController],
  providers: [
    ItemsGarageService,
    GarageItemQueryService,
    GarageItemCommandService,
    GarageItemGroupService,
    GarageItemMatchService,
    GarageLineItemResolver,
    { provide: GARAGE_ITEM_CATALOG, useExisting: GarageItemMatchService },
  ],
  exports: [ItemsGarageService, GARAGE_ITEM_CATALOG, GarageLineItemResolver],
})
export class ItemsGarageModule {}
