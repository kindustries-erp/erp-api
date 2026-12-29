import { BusinessPartnersManagementService } from './business-partners-management.service';
import {
  BusinessPartnerLinkService,
  BusinessPartnerScopeService,
  BusinessPartnersCoreService,
} from '@/v2/core/data/business-partners';

import type { GaragePartnerBridgeService } from '@/v2/modules/customers-garage';

describe('BusinessPartnersManagementService (Facade)', () => {
  let service: BusinessPartnersManagementService;
  let core: Partial<BusinessPartnersCoreService>;
  let scopes: { listByPartnerIds: jest.Mock; replace: jest.Mock };
  let garage: { syncFromPartner: jest.Mock };
  let links: { list: jest.Mock; create: jest.Mock; remove: jest.Mock };

  beforeEach(() => {
    core = {
      findAll: jest.fn().mockResolvedValue({ items: [{ id: 'id-1' }] }),
      findOne: jest
        .fn()
        .mockResolvedValue({ message: 'OK', data: { id: 'id-1' } }),
      create: jest
        .fn()
        .mockResolvedValue({ message: 'OK', data: { id: 'id-new' } }),
      update: jest
        .fn()
        .mockResolvedValue({ message: 'OK', data: { id: 'id-1' } }),
      remove: jest.fn().mockResolvedValue({ message: 'OK', data: {} }),
      getNextCode: jest.fn().mockResolvedValue({ nextCode: 'NCC-001' }),
      findColumnOptions: jest.fn().mockResolvedValue({ items: [], total: 0 }),
      listOptions: jest.fn().mockResolvedValue({ items: [], total: 0 }),
      syncFromInvoices: jest.fn().mockResolvedValue({ created: 0, items: [] }),
      ensurePartnerForInvoiceKey: jest.fn().mockResolvedValue('partner-uuid'),
    };
    const garageScope = { id: 's1', groupKey: 'GARAGE', role: 'CUSTOMER' };
    scopes = {
      listByPartnerIds: jest
        .fn()
        .mockResolvedValue(new Map([['id-1', [garageScope]]])),
      replace: jest.fn().mockResolvedValue([garageScope]),
    };
    links = {
      list: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue([{ id: 'l1' }]),
      remove: jest.fn().mockResolvedValue([]),
    };
    garage = { syncFromPartner: jest.fn().mockResolvedValue(null) };
    service = new BusinessPartnersManagementService(
      core as BusinessPartnersCoreService,
      scopes as unknown as BusinessPartnerScopeService,
      links as unknown as BusinessPartnerLinkService,
      garage as unknown as GaragePartnerBridgeService,
    );
  });

  it('delegates findAll to core service', async () => {
    const query = { page: 1, pageSize: 20 };
    await service.findAll(query);
    expect(core.findAll).toHaveBeenCalledWith(query);
  });

  it('delegates findOne to core service', async () => {
    await service.findOne('id-1');
    expect(core.findOne).toHaveBeenCalledWith('id-1');
  });

  it('delegates create to core service', async () => {
    const dto = { name: 'Partner A', partnerType: 'CUSTOMER' } as any;
    await service.create(dto);
    expect(core.create).toHaveBeenCalledWith(dto);
  });

  it('delegates update to core service', async () => {
    const dto = { name: 'Partner B' };
    await service.update('id-1', dto as any);
    expect(core.update).toHaveBeenCalledWith('id-1', dto);
  });

  it('delegates remove to core service', async () => {
    await service.remove('id-1');
    expect(core.remove).toHaveBeenCalledWith('id-1');
  });

  it('delegates getNextCode to core service', async () => {
    await service.getNextCode('VENDOR');
    expect(core.getNextCode).toHaveBeenCalledWith('VENDOR');
  });

  it('delegates findColumnOptions to core service', async () => {
    await service.findColumnOptions('code', 'test', 1, 20);
    expect(core.findColumnOptions).toHaveBeenCalledWith(
      'code',
      'test',
      1,
      20,
      undefined,
      undefined,
    );
  });

  it('delegates listOptions to core service', async () => {
    const dto = { direction: 'IN' as const };
    await service.listOptions(dto);
    expect(core.listOptions).toHaveBeenCalledWith(dto);
  });

  it('delegates syncFromInvoices to core service', async () => {
    await service.syncFromInvoices(true);
    expect(core.syncFromInvoices).toHaveBeenCalledWith(true);
  });

  it('delegates ensurePartnerForInvoiceKey to core service', async () => {
    const ref = {
      taxCode: '0123456789',
      name: 'ABC',
      partnerType: 'VENDOR' as const,
    };
    await service.ensurePartnerForInvoiceKey(ref);
    expect(core.ensurePartnerForInvoiceKey).toHaveBeenCalledWith(ref);
  });

  it('ghép phân hệ vào từng dòng của danh sách và vào chi tiết', async () => {
    const page = await service.findAll({ page: 1, pageSize: 20 });
    expect(scopes.listByPartnerIds).toHaveBeenCalledWith(['id-1']);
    expect(page.items[0]).toMatchObject({ scopes: [{ groupKey: 'GARAGE' }] });
    const detail = await service.findOne('id-1');
    expect(detail.data.scopes).toHaveLength(1);
  });

  it('tạo mới không khai phân hệ thì đối tác không thuộc phân hệ nào', async () => {
    await service.create({ name: 'A', partnerType: 'CUSTOMER' } as any);
    expect(scopes.replace).toHaveBeenCalledWith(
      'id-new',
      [],
      expect.any(String),
    );
  });

  it('sửa không gửi scopes thì giữ phân hệ cũ, gửi thì thay toàn bộ', async () => {
    await service.update('id-1', { name: 'B' } as any);
    expect(scopes.replace).not.toHaveBeenCalled();
    await service.update('id-1', { scopes: [] } as any);
    expect(scopes.replace).toHaveBeenCalledWith('id-1', [], expect.any(String));
  });

  it('liên kết: kiểm đối tác tồn tại khi đọc, chuyển người tạo khi ghi', async () => {
    await service.listLinks('id-1');
    expect(core.findOne).toHaveBeenCalledWith('id-1');
    const dto = { relatedPartnerId: 'id-2' };
    const created = await service.createLink('id-1', dto, 'user-1');
    expect(links.create).toHaveBeenCalledWith('id-1', dto, 'user-1');
    expect(created.items).toEqual([{ id: 'l1' }]);
    await service.removeLink('id-1', 'l1');
    expect(links.remove).toHaveBeenCalledWith('id-1', 'l1');
  });

  it('gắn phân hệ Garage thì tạo khách tương ứng trong Garage, phân hệ khác thì không', async () => {
    await service.update('id-1', { scopes: [{ groupKey: 'GARAGE' }] } as any);
    expect(garage.syncFromPartner).toHaveBeenCalledWith('id-1');
    garage.syncFromPartner.mockClear();
    scopes.replace.mockResolvedValueOnce([{ id: 's2', groupKey: 'VINFAST' }]);
    await service.update('id-1', { scopes: [{ groupKey: 'VINFAST' }] } as any);
    expect(garage.syncFromPartner).not.toHaveBeenCalled();
  });
});
