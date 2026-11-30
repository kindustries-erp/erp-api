import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CoreUserPreference } from '@/users/entities/core-user-preference.entity';
import { UserFontSizePreset, UserLoadingVariant } from '../dto/ui-configs.dto';
import { UserPreferencesCommandService } from './user-preferences-command.service';
import { UserPreferencesQueryService } from './user-preferences-query.service';

describe('UserPreferencesCommandService', () => {
  let service: UserPreferencesCommandService;
  let repo: jest.Mocked<Repository<CoreUserPreference>>;
  let query: jest.Mocked<UserPreferencesQueryService>;

  beforeEach(async () => {
    const mockRepo = { save: jest.fn((v) => Promise.resolve(v)) };
    const mockQuery = { getOrCreateForUser: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPreferencesCommandService,
        {
          provide: getRepositoryToken(CoreUserPreference),
          useValue: mockRepo,
        },
        {
          provide: UserPreferencesQueryService,
          useValue: mockQuery,
        },
      ],
    }).compile();

    service = module.get(UserPreferencesCommandService);
    repo = module.get(getRepositoryToken(CoreUserPreference));
    query = module.get(UserPreferencesQueryService);
  });

  it('merges uiConfigs into existing preferences and saves', async () => {
    const current = {
      id: '1',
      userId: 'u1',
      theme: 'classic-dark',
      language: 'vi',
      tableConfigs: {},
      uiConfigs: { sidebarCollapsed: true },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as CoreUserPreference;
    query.getOrCreateForUser.mockResolvedValueOnce(current);

    const saved = await service.updateForUser('u1', {
      uiConfigs: {
        fontSize: UserFontSizePreset.LG,
        loadingVariant: UserLoadingVariant.ORBIT,
        topProgressBarEnabled: false,
      },
    });

    expect(saved.uiConfigs).toEqual({
      sidebarCollapsed: true,
      fontSize: UserFontSizePreset.LG,
      loadingVariant: UserLoadingVariant.ORBIT,
      topProgressBarEnabled: false,
    });
    expect(repo.save).toHaveBeenCalledWith(current);
  });
});
