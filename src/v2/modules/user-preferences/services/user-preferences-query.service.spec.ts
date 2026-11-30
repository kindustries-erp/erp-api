import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { CoreUserPreference } from '@/users/entities/core-user-preference.entity';
import { UserPreferencesQueryService } from './user-preferences-query.service';

describe('UserPreferencesQueryService', () => {
  let service: UserPreferencesQueryService;
  let repo: jest.Mocked<Repository<CoreUserPreference>>;

  beforeEach(async () => {
    const mockRepo = {
      findOne: jest.fn(),
      create: jest.fn((v) => v as CoreUserPreference),
      save: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPreferencesQueryService,
        {
          provide: getRepositoryToken(CoreUserPreference),
          useValue: mockRepo,
        },
      ],
    }).compile();

    service = module.get(UserPreferencesQueryService);
    repo = module.get(getRepositoryToken(CoreUserPreference));
  });

  it('returns existing preference without creating a new row', async () => {
    const existing = {
      id: '1',
      userId: 'u1',
      theme: 'midnight',
    } as CoreUserPreference;
    repo.findOne.mockResolvedValueOnce(existing);

    const result = await service.getOrCreateForUser('u1');
    expect(result).toBe(existing);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('creates default preference when not found', async () => {
    const created = {
      id: '2',
      userId: 'u2',
      theme: 'classic',
      language: 'vi',
      tableConfigs: {},
      uiConfigs: {},
    } as CoreUserPreference;
    repo.findOne.mockResolvedValueOnce(null);
    repo.save.mockResolvedValueOnce(created);

    const result = await service.getOrCreateForUser('u2');
    expect(result).toEqual(created);
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('recovers from 23505 unique constraint race by re-fetching', async () => {
    const raced = { id: '3', userId: 'u3' } as CoreUserPreference;
    repo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(raced);
    const err = new QueryFailedError('INSERT', [], {
      code: '23505',
    } as unknown as Error);
    repo.save.mockRejectedValueOnce(err);

    const result = await service.getOrCreateForUser('u3');
    expect(result).toBe(raced);
  });
});
