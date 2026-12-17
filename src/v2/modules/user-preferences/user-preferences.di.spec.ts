import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { UserPreferencesController } from './controllers/user-preferences.controller';
import { UserPreferencesCommandService } from './services/user-preferences-command.service';
import { UserPreferencesQueryService } from './services/user-preferences-query.service';
import { UserPreferencesModule } from './user-preferences.module';
import { UserPreferencesService } from './user-preferences.service';

describe('UserPreferencesModule DI', () => {
  it('registers controller, services and exports cleanly', () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      UserPreferencesModule,
    );
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      UserPreferencesModule,
    );
    const exportsList = Reflect.getMetadata(
      MODULE_METADATA.EXPORTS,
      UserPreferencesModule,
    );

    expect(controllers).toEqual([UserPreferencesController]);
    expect(providers).toEqual(
      expect.arrayContaining([
        UserPreferencesQueryService,
        UserPreferencesCommandService,
        UserPreferencesService,
      ]),
    );
    expect(exportsList).toEqual([UserPreferencesService]);
  });
});
