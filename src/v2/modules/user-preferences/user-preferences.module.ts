import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserPreference } from '@/v2/modules/user-preferences/entities/user-preference.entity';
import { UserPreferencesController } from './controllers/user-preferences.controller';
import { UserPreferencesCommandService } from './services/user-preferences-command.service';
import { UserPreferencesQueryService } from './services/user-preferences-query.service';
import { UserPreferencesService } from './user-preferences.service';

@Module({
  imports: [TypeOrmModule.forFeature([UserPreference])],
  controllers: [UserPreferencesController],
  providers: [
    UserPreferencesQueryService,
    UserPreferencesCommandService,
    UserPreferencesService,
  ],
  exports: [UserPreferencesService],
})
export class UserPreferencesModule {}
