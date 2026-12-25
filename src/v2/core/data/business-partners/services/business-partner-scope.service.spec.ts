import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { BusinessPartnerScope } from '../entities/business-partner-scope.entity';
import { BusinessPartnerScopeService } from './business-partner-scope.service';

describe('BusinessPartnerScopeService', () => {
  const scope = (over: Partial<BusinessPartnerScope>): BusinessPartnerScope =>
    ({
      id: 's1',
      partnerId: 'p1',
      groupKey: 'GARAGE',
      role: 'CUSTOMER',
      accountKey: null,
      localCode: null,
      isDeleted: false,
      ...over,
    }) as BusinessPartnerScope;

  let owner: { partnerId: string } | undefined;
  let repo: {
    find: jest.Mock;
    findOne: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let service: BusinessPartnerScopeService;

  beforeEach(() => {
    owner = undefined;
    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn(() => Promise.resolve(owner)),
    };
    repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
      create: jest.fn((value: object) => ({ id: 'new', ...value })),
      createQueryBuilder: jest.fn(() => qb),
    };
    service = new BusinessPartnerScopeService(
      repo as unknown as Repository<BusinessPartnerScope>,
    );
  });

  it('gom phân hệ theo đối tác, không truy vấn khi danh sách rỗng', async () => {
    expect((await service.listByPartnerIds([])).size).toBe(0);
    expect(repo.find).not.toHaveBeenCalled();
    repo.find.mockResolvedValue([
      scope({ id: 's1', partnerId: 'p1' }),
      scope({ id: 's2', partnerId: 'p1', groupKey: 'VINFAST', role: 'VENDOR' }),
    ]);
    const map = await service.listByPartnerIds(['p1', 'p2']);
    expect(map.get('p1')).toHaveLength(2);
    expect(map.get('p2')).toBeUndefined();
  });

  it('một đối tác dùng cho nhiều phân hệ: thêm phân hệ mới, sửa phân hệ cũ, gỡ phân hệ không còn khai', async () => {
    const garage = scope({ id: 's1' });
    const vinfast = scope({ id: 's2', groupKey: 'VINFAST' });
    repo.find.mockResolvedValue([garage, vinfast]);
    const result = await service.replace('p1', [
      {
        groupKey: 'GARAGE',
        role: 'BOTH',
        accountKey: 'MAIN',
        localCode: ' KHA-1 ',
      },
    ]);
    expect(result).toEqual([
      {
        id: 's1',
        groupKey: 'GARAGE',
        role: 'BOTH',
        accountKey: 'MAIN',
        localCode: 'KHA-1',
      },
    ]);
    const saved = repo.save.mock.calls[0][0] as BusinessPartnerScope[];
    expect(saved.find((row) => row.id === 's2')?.isDeleted).toBe(true);
  });

  it('từ chối khai một phân hệ hai lần', async () => {
    await expect(
      service.replace('p1', [{ groupKey: 'GARAGE' }, { groupKey: 'GARAGE' }]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('mã trong phân hệ đã thuộc đối tác khác thì từ chối, thuộc chính nó thì cho qua', async () => {
    owner = { partnerId: 'p2' };
    await expect(
      service.replace('p1', [{ groupKey: 'GARAGE', localCode: 'KHA-1' }]),
    ).rejects.toBeInstanceOf(BadRequestException);
    owner = { partnerId: 'p1' };
    await expect(
      service.replace('p1', [{ groupKey: 'GARAGE', localCode: 'KHA-1' }]),
    ).resolves.toHaveLength(1);
  });

  it('ensure: đã thuộc phân hệ thì giữ dòng cũ, chưa thuộc thì thêm', async () => {
    const existing = scope({ id: 's1', role: 'VENDOR' });
    repo.findOne.mockResolvedValueOnce(existing);
    expect(await service.ensure('p1', { groupKey: 'GARAGE' })).toBe(existing);
    expect(repo.save).not.toHaveBeenCalled();
    const created = await service.ensure('p1', {
      groupKey: 'GARAGE',
      accountKey: 'OJ',
      localCode: 'KHA-9',
    });
    expect(created).toMatchObject({
      partnerId: 'p1',
      role: 'CUSTOMER',
      accountKey: 'OJ',
      localCode: 'KHA-9',
    });
  });

  it('sửa không gửi tài khoản và mã thì giữ khóa khách trên phiếu, gửi rỗng mới xóa', async () => {
    repo.find.mockResolvedValue([
      scope({ id: 's1', accountKey: 'MAIN', localCode: 'KHA-1' }),
    ]);
    owner = { partnerId: 'p1' };
    const kept = await service.replace('p1', [{ groupKey: 'GARAGE' }]);
    expect(kept[0]).toMatchObject({ accountKey: 'MAIN', localCode: 'KHA-1' });
    const cleared = await service.replace('p1', [
      { groupKey: 'GARAGE', accountKey: '', localCode: '' },
    ]);
    expect(cleared[0]).toMatchObject({ accountKey: null, localCode: null });
  });
});
