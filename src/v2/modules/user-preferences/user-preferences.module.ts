import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoreUserPreference } from '@/users/entities/core-user-preference.entity';
import { UserPreferencesController } from './controllers/user-preferences.controller';
import { UserPreferencesCommandService } from './services/user-preferences-command.service';
import { UserPreferencesQueryService } from './services/user-preferences-query.service';
import { UserPreferencesService } from './user-preferences.service';

@Module({
  imports: [TypeOrmModule.forFeature([CoreUserPreference])],
  controllers: [UserPreferencesController],
  providers: [
    UserPreferencesQueryService,
    UserPreferencesCommandService,
    UserPreferencesService,
  ],
  exports: [UserPreferencesService],
})
export class UserPreferencesModule {}
