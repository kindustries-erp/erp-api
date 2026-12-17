import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { CompanyProfileManagement } from '../entities/company-profile-management.entity';
import { CompanyProfileCommandService } from './company-profile-command.service';
import type { CompanyProfileQueryService } from './company-profile-query.service';

describe('CompanyProfileCommandService', () => {
  it('cập nhật company_profile_management, merge extraData và mirror sang company_profile cũ', async () => {
    const existing = {
      id: '11111111-1111-1111-1111-111111111111',
      companyName: 'Old Name',
      shortName: null,
      taxCode: null,
      address: null,
      mobiPhone: null,
      email: null,
      note: null,
      logo: null,
      extraData: { existingKey: 'keep' },
    } as unknown as CompanyProfileManagement;

    const legacyEntity = {
      id: existing.id,
      company_name: 'Old Name',
      gdt_portal_password: 'secret-keep-untouched',
    } as CompanyProfile;

    const v2Repo = {
      save: jest.fn((v) => Promise.resolve(v)),
    };
    const legacyRepo = {
      findOne: jest.fn().mockResolvedValue(legacyEntity),
      create: jest.fn((v) => v),
      save: jest.fn((v) => Promise.resolve(v)),
    };

    const manager = {
      getRepository: jest.fn((target) =>
        target === CompanyProfile ? legacyRepo : v2Repo,
      ),
    } as unknown as EntityManager;

    const dataSource = {
      transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
        cb(manager),
      ),
    } as unknown as DataSource;

    const queryService = {
      getOrCreateSingleton: jest.fn().mockResolvedValue(existing),
    } as unknown as CompanyProfileQueryService;

    const service = new CompanyProfileCommandService(
      dataSource,
      {
        target: CompanyProfileManagement,
      } as Repository<CompanyProfileManagement>,
      queryService,
    );

    const saved = await service.updateSingleton({
      companyName: 'Greenway Auto',
      shortName: 'GREENWAY',
      extraData: { theme: 'dark' },
    });

    expect(saved.companyName).toBe('Greenway Auto');
    expect(saved.shortName).toBe('GREENWAY');
    expect(saved.extraData).toEqual({ existingKey: 'keep', theme: 'dark' });
    expect(legacyRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: existing.id,
        company_name: 'Greenway Auto',
        gdt_portal_password: 'secret-keep-untouched',
      }),
    );
  });
});
