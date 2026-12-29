import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { BusinessPartnerLink } from '../entities/business-partner-link.entity';
import { BusinessPartner } from '../entities/business-partner.entity';
import { BusinessPartnerLinkService } from './business-partner-link.service';

describe('BusinessPartnerLinkService', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const partner = (id: string, code: string) =>
    ({
      id,
      code,
      name: code,
      taxCode: null,
      partnerType: 'CUSTOMER',
    }) as BusinessPartner;
  const link = (over: Partial<BusinessPartnerLink> = {}) =>
    ({
      id: 'l1',
      partnerId: A,
      relatedPartnerId: B,
      linkType: 'SAME_ENTITY',
      note: null,
      isDeleted: false,
      createdAt: new Date('2026-12-24T00:00:00Z'),
      ...over,
    }) as BusinessPartnerLink;

  let links: {
    find: jest.Mock;
    findOne: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
  };
  let partners: { find: jest.Mock; count: jest.Mock };
  let service: BusinessPartnerLinkService;

  beforeEach(() => {
    links = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
      create: jest.fn((value: object) => value),
    };
    partners = {
      find: jest
        .fn()
        .mockResolvedValue([partner(A, 'KH-001'), partner(B, 'KHA-000148')]),
      count: jest.fn().mockResolvedValue(2),
    };
    service = new BusinessPartnerLinkService(
      links as unknown as Repository<BusinessPartnerLink>,
      partners as unknown as Repository<BusinessPartner>,
    );
  });

  it('liệt kê từ cả hai phía: bên còn lại luôn là đối tác kia', async () => {
    links.find.mockResolvedValue([link()]);
    expect((await service.list(A))[0].partner.id).toBe(B);
    expect((await service.list(B))[0].partner.id).toBe(A);
  });

  it('ẩn liên kết khi đối tác bên kia đã bị xóa mềm', async () => {
    links.find.mockResolvedValue([link()]);
    partners.find.mockResolvedValue([]);
    expect(await service.list(A)).toEqual([]);
  });

  it('lưu cặp theo thứ tự id nên liên kết từ B sang A vẫn là một cặp', async () => {
    await service.create(B, { relatedPartnerId: A, note: '  trùng  ' }, 'u1');
    expect(links.save).toHaveBeenCalledWith(
      expect.objectContaining({
        partnerId: A,
        relatedPartnerId: B,
        linkType: 'SAME_ENTITY',
        note: 'trùng',
        createdBy: 'u1',
      }),
    );
  });

  it('từ chối tự liên kết, liên kết trùng và đối tác không tồn tại', async () => {
    await expect(
      service.create(A, { relatedPartnerId: A }, null),
    ).rejects.toBeInstanceOf(BadRequestException);
    links.findOne.mockResolvedValueOnce(link());
    await expect(
      service.create(A, { relatedPartnerId: B }, null),
    ).rejects.toBeInstanceOf(BadRequestException);
    partners.count.mockResolvedValueOnce(1);
    await expect(
      service.create(A, { relatedPartnerId: B }, null),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(links.save).not.toHaveBeenCalled();
  });

  it('gỡ là xóa mềm, và chỉ gỡ được liên kết của chính đối tác đó', async () => {
    const row = link();
    links.findOne.mockResolvedValue(row);
    await service.remove(B, 'l1');
    expect(row.isDeleted).toBe(true);
    links.findOne.mockResolvedValue(link());
    await expect(
      service.remove('33333333-3333-4333-8333-333333333333', 'l1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
