import { Test } from '@nestjs/testing';
import { CompanyProfileManagementService } from './company-profile-management.service';
import { CompanyProfileCommandService } from './services/company-profile-command.service';
import { CompanyProfileQueryService } from './services/company-profile-query.service';

describe('CompanyProfileManagementService (Facade)', () => {
  let service: CompanyProfileManagementService;
  const queryService = {
    getOrCreateSingleton: jest.fn(),
  };
  const commandService = {
    updateSingleton: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const mod = await Test.createTestingModule({
      providers: [
        CompanyProfileManagementService,
        { provide: CompanyProfileQueryService, useValue: queryService },
        { provide: CompanyProfileCommandService, useValue: commandService },
      ],
    }).compile();

    service = mod.get(CompanyProfileManagementService);
  });

  it('getProfile() trả về DTO response đã map', async () => {
    const now = new Date();
    queryService.getOrCreateSingleton.mockResolvedValue({
      id: 'uuid-1',
      companyName: 'Greenway',
      shortName: 'GW',
      taxCode: '0318',
      address: 'HCM',
      mobiPhone: '0909',
      email: 'a@b.vn',
      note: null,
      logo: null,
      extraData: {},
      createdAt: now,
      updatedAt: now,
    });

    const dto = await service.getProfile();
    expect(dto.companyName).toBe('Greenway');
    expect(dto.shortName).toBe('GW');
  });

  it('updateProfile() gọi commandService và trả về DTO response', async () => {
    const now = new Date();
    commandService.updateSingleton.mockResolvedValue({
      id: 'uuid-1',
      companyName: 'Greenway Updated',
      shortName: 'GW-DEMO',
      taxCode: null,
      address: null,
      mobiPhone: null,
      email: null,
      note: null,
      logo: null,
      extraData: {},
      createdAt: now,
      updatedAt: now,
    });

    const dto = await service.updateProfile({
      companyName: 'Greenway Updated',
      shortName: 'GW-DEMO',
    });
    expect(commandService.updateSingleton).toHaveBeenCalledWith({
      companyName: 'Greenway Updated',
      shortName: 'GW-DEMO',
    });
    expect(dto.shortName).toBe('GW-DEMO');
  });

  it('accountingRegime: trả TT200 khi đã cấu hình, mặc định TT133 khi thiếu', async () => {
    queryService.getOrCreateSingleton.mockResolvedValueOnce({
      id: 'uuid-1',
      companyName: 'Greenway',
      extraData: {},
      accountingRegime: 'TT200',
    });
    expect((await service.getProfile()).accountingRegime).toBe('TT200');
    queryService.getOrCreateSingleton.mockResolvedValueOnce({
      id: 'uuid-1',
      companyName: 'Greenway',
      extraData: {},
    });
    await expect(service.getAccountingRegime()).resolves.toBe('TT133');
  });
});
