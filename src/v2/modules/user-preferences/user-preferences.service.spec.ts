import { Test, TestingModule } from '@nestjs/testing';
import type { UserPreference } from '@/v2/modules/user-preferences/entities/user-preference.entity';
import { UserFontSizePreset, UserLoadingVariant } from './dto/ui-configs.dto';
import { UserPreferencesCommandService } from './services/user-preferences-command.service';
import { UserPreferencesQueryService } from './services/user-preferences-query.service';
import { UserPreferencesService } from './user-preferences.service';

describe('UserPreferencesService (Facade)', () => {
  let service: UserPreferencesService;
  let query: jest.Mocked<UserPreferencesQueryService>;
  let command: jest.Mocked<UserPreferencesCommandService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPreferencesService,
        {
          provide: UserPreferencesQueryService,
          useValue: { getOrCreateForUser: jest.fn() },
        },
        {
          provide: UserPreferencesCommandService,
          useValue: { updateForUser: jest.fn() },
        },
      ],
    }).compile();

    service = module.get(UserPreferencesService);
    query = module.get(UserPreferencesQueryService);
    command = module.get(UserPreferencesCommandService);
  });

  it('delegates getForUser and maps to UserPreferencesResponseDto', async () => {
    query.getOrCreateForUser.mockResolvedValueOnce({
      id: '1',
      userId: 'u1',
      theme: 'classic-dark',
      language: 'vi',
      tableConfigs: {},
      uiConfigs: { fontSize: 'lg' },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as UserPreference);

    const res = await service.getForUser('u1');
    expect(query.getOrCreateForUser).toHaveBeenCalledWith('u1');
    expect(res).toEqual({
      theme: 'classic-dark',
      language: 'vi',
      uiConfigs: {
        fontSize: UserFontSizePreset.LG,
        loadingVariant: UserLoadingVariant.SUPERCAR_ROAD,
        topProgressBarEnabled: true,
        timezone: 'system',
      },
    });
  });

  it('delegates updateForUser and maps updated entity', async () => {
    command.updateForUser.mockResolvedValueOnce({
      id: '1',
      userId: 'u1',
      theme: 'midnight',
      language: 'en',
      tableConfigs: {},
      uiConfigs: {
        fontSize: 'xl',
        loadingVariant: 'grid',
        topProgressBarEnabled: false,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as UserPreference);

    const res = await service.updateForUser('u1', {
      uiConfigs: { fontSize: UserFontSizePreset.XL },
    });
    expect(command.updateForUser).toHaveBeenCalledWith('u1', {
      uiConfigs: { fontSize: UserFontSizePreset.XL },
    });
    expect(res.uiConfigs.loadingVariant).toBe(UserLoadingVariant.GRID);
    expect(res.uiConfigs.topProgressBarEnabled).toBe(false);
  });
});
