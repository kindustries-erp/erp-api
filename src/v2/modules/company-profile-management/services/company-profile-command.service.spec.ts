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

  it('gán accountingRegime hợp lệ, bỏ qua giá trị lạ và không mirror sang bảng cũ', async () => {
    const profile = {
      id: '11111111-1111-1111-1111-111111111111',
      companyName: 'X',
      extraData: {},
      accountingRegime: 'TT200',
    } as unknown as CompanyProfileManagement;
    const repo = { save: jest.fn((v) => Promise.resolve(v)) };
    const legacyRepo = {
      findOne: jest.fn().mockResolvedValue({ id: profile.id }),
      create: jest.fn((v) => v),
      save: jest.fn((v) => Promise.resolve(v)),
    };
    const manager = {
      getRepository: jest.fn((t) => (t === CompanyProfile ? legacyRepo : repo)),
    } as unknown as EntityManager;
    const service = new CompanyProfileCommandService(
      {
        transaction: jest.fn((cb: (m: EntityManager) => unknown) =>
          cb(manager),
        ),
      } as unknown as DataSource,
      {
        target: CompanyProfileManagement,
      } as Repository<CompanyProfileManagement>,
      {
        getOrCreateSingleton: jest.fn().mockResolvedValue(profile),
      } as unknown as CompanyProfileQueryService,
    );
    const saved = await service.updateSingleton({
      accountingRegime: 'TT133',
    } as never);
    expect(saved.accountingRegime).toBe('TT133');
    expect(legacyRepo.save.mock.calls[0][0]).not.toHaveProperty(
      'accountingRegime',
    );
    await service.updateSingleton({ accountingRegime: 'TT999' } as never);
    expect(saved.accountingRegime).toBe('TT133');
  });

  describe('tài khoản treo chờ hóa đơn', () => {
    const run = async (dto: object, found: number, current: object = {}) => {
      const profile = {
        id: 'p1',
        companyName: 'X',
        extraData: {},
        ...current,
      } as unknown as CompanyProfileManagement;
      const repo = {
        save: jest.fn((v) => Promise.resolve(v)),
        findOne: jest.fn().mockResolvedValue({ id: 'p1' }),
        create: jest.fn((v) => v),
        count: jest.fn().mockResolvedValue(found),
      };
      const manager = { getRepository: () => repo } as unknown as EntityManager;
      const service = new CompanyProfileCommandService(
        {
          transaction: (cb: (m: EntityManager) => Promise<unknown>) =>
            cb(manager),
        } as unknown as DataSource,
        {
          target: CompanyProfileManagement,
        } as Repository<CompanyProfileManagement>,
        {
          getOrCreateSingleton: jest.fn().mockResolvedValue(profile),
        } as unknown as CompanyProfileQueryService,
      );
      return service.updateSingleton(dto);
    };

    it('lưu tài khoản hợp lệ, gửi null để dùng lại mặc định', async () => {
      const saved = await run(
        { purchaseAccrualAccountId: 'a1', saleAccrualAccountId: null },
        1,
      );
      expect(saved.purchaseAccrualAccountId).toBe('a1');
      expect(saved.saleAccrualAccountId).toBeNull();
    });

    it('tài khoản đã chọn nay ngừng dùng: vẫn lưu được thông tin khác', async () => {
      const saved = await run(
        { note: 'ghi chú', purchaseAccrualAccountId: 'a1' },
        0,
        { purchaseAccrualAccountId: 'a1' },
      );
      expect(saved.note).toBe('ghi chú');
    });

    it('từ chối tài khoản con, đã ngừng, hoặc mua và bán trùng nhau', async () => {
      await expect(run({ purchaseAccrualAccountId: 'a1' }, 0)).rejects.toThrow(
        'tài khoản gốc',
      );
      await expect(
        run({ purchaseAccrualAccountId: 'a1', saleAccrualAccountId: 'a1' }, 1),
      ).rejects.toThrow('khác nhau');
    });
  });
});
