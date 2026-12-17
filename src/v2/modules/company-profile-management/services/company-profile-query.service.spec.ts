import type { Repository } from 'typeorm';
import { CompanyProfileManagement } from '../entities/company-profile-management.entity';
import { CompanyProfileQueryService } from './company-profile-query.service';

describe('CompanyProfileQueryService', () => {
  const makeRepo = () =>
    ({
      target: CompanyProfileManagement,
      findOne: jest.fn(),
      create: jest.fn((v) => v),
      save: jest.fn((v) => Promise.resolve({ id: 'uuid-1', ...v })),
    }) as unknown as Repository<CompanyProfileManagement>;

  it('trả về bản ghi singleton hiện có khi đã tồn tại', async () => {
    const repo = makeRepo();
    const existing = {
      id: 'uuid-1',
      companyName: 'Greenway Auto',
      shortName: 'GREENWAY',
    } as CompanyProfileManagement;
    (repo.findOne as jest.Mock).mockResolvedValue(existing);

    const service = new CompanyProfileQueryService(repo);
    const result = await service.getOrCreateSingleton();

    expect(result).toBe(existing);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { isDeleted: false },
      order: { createdAt: 'ASC' },
    });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('tự khởi tạo bản ghi mặc định khi bảng trống', async () => {
    const repo = makeRepo();
    (repo.findOne as jest.Mock).mockResolvedValue(null);

    const service = new CompanyProfileQueryService(repo);
    const result = await service.getOrCreateSingleton();

    expect(repo.create).toHaveBeenCalledWith({
      companyName: 'Your Company Name',
      shortName: null,
      extraData: {},
      isDeleted: false,
    });
    expect(repo.save).toHaveBeenCalled();
    expect(result.companyName).toBe('Your Company Name');
  });
});
