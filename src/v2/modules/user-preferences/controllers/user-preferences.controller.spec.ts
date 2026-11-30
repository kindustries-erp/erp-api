import 'reflect-metadata';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { UserFontSizePreset } from '../dto/ui-configs.dto';
import { UserPreferencesService } from '../user-preferences.service';
import { UserPreferencesController } from './user-preferences.controller';

describe('UserPreferencesController', () => {
  let controller: UserPreferencesController;
  let service: jest.Mocked<UserPreferencesService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserPreferencesController],
      providers: [
        {
          provide: UserPreferencesService,
          useValue: {
            getForUser: jest.fn(),
            updateForUser: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get(UserPreferencesController);
    service = module.get(UserPreferencesService);
  });

  it('mounts at api/v2/user-preferences with JwtAuthGuard', () => {
    const path = Reflect.getMetadata(PATH_METADATA, UserPreferencesController);
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UserPreferencesController,
    );
    expect(path).toBe('api/v2/user-preferences');
    expect(guards).toContain(JwtAuthGuard);
  });

  it('returns envelope { message, data } for getPreferences', async () => {
    const payload = {
      theme: 'classic',
      language: 'vi',
      uiConfigs: {
        fontSize: UserFontSizePreset.MD,
        loadingVariant: 'supercar-road' as const,
        topProgressBarEnabled: true,
      },
    };
    service.getForUser.mockResolvedValueOnce(payload as never);

    const res = await controller.getPreferences({
      user: { sub: 'u1' },
    } as never);
    expect(service.getForUser).toHaveBeenCalledWith('u1');
    expect(res.data).toEqual(payload);
  });

  it('passes req.user.sub and dto to updatePreferences', async () => {
    service.updateForUser.mockResolvedValueOnce({} as never);
    await controller.updatePreferences({ user: { sub: 'u2' } } as never, {
      uiConfigs: { fontSize: UserFontSizePreset.LG },
    });
    expect(service.updateForUser).toHaveBeenCalledWith('u2', {
      uiConfigs: { fontSize: UserFontSizePreset.LG },
    });
  });
});
