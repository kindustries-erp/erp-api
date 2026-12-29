import type { DataSource } from 'typeorm';

import {
  BusinessPartner,
  BusinessPartnerScope,
} from '@/v2/core/data/business-partners';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';
import { GaragePartnerBridgeService } from './garage-partner-bridge.service';

jest.mock('./garage-customer-resolver.service', () => ({
  nextGarageCustomerCode: jest.fn().mockResolvedValue('KHG-0009'),
}));

describe('GaragePartnerBridgeService', () => {
  type Found = {
    scope?: Partial<BusinessPartnerScope> | null;
    partner?: Partial<BusinessPartner> | null;
    linked?: Partial<GarageCustomer> | null;
    sameTax?: Partial<GarageCustomer> | null;
    samePhone?: Partial<GarageCustomer> | null;
  };
  const setup = (found: Found) => {
    const saved: Array<{ entity: unknown; value: Record<string, unknown> }> =
      [];
    const m = {
      findOne: jest.fn(
        (entity: unknown, options: { where: Record<string, unknown> }) => {
          if (entity === BusinessPartnerScope) return found.scope ?? null;
          if (entity === BusinessPartner) return found.partner ?? null;
          if ('businessPartnerId' in options.where) return found.linked ?? null;
          if ('taxCode' in options.where) return found.sameTax ?? null;
          return found.samePhone ?? null;
        },
      ),
      create: jest.fn((_entity: unknown, value: object) => value),
      save: jest.fn((entity: unknown, value: Record<string, unknown>) => {
        saved.push({ entity, value });
        return value;
      }),
    };
    const dataSource = {
      transaction: <T>(run: (manager: typeof m) => Promise<T>) => run(m),
    } as unknown as DataSource;
    return { service: new GaragePartnerBridgeService(dataSource), saved };
  };
  const scope: Partial<BusinessPartnerScope> = {
    partnerId: 'p1',
    groupKey: 'GARAGE',
    role: 'CUSTOMER',
  };
  const partner = {
    id: 'p1',
    name: 'Công ty A',
    taxCode: '0312345678',
    phone: '0912345678',
    email: null,
    address: null,
  };

  it('đối tác không có phân hệ Garage thì không tạo khách', async () => {
    const { service, saved } = setup({ scope: null, partner });
    expect(await service.syncFromPartner('p1')).toBeNull();
    expect(saved).toHaveLength(0);
  });

  it('đã có khách nối tới đối tác thì trả khách đó', async () => {
    const linked = { id: 'c1', businessPartnerId: 'p1' };
    const { service, saved } = setup({ scope, partner, linked });
    expect(await service.syncFromPartner('p1')).toBe(linked);
    expect(saved).toHaveLength(0);
  });

  it('khách Garage trùng MST chưa nối thì nối vào đối tác', async () => {
    const sameTax = { id: 'c2', businessPartnerId: null };
    const { service, saved } = setup({ scope, partner, sameTax });
    await service.syncFromPartner('p1');
    expect(saved).toEqual([
      { entity: GarageCustomer, value: { id: 'c2', businessPartnerId: 'p1' } },
    ]);
  });

  it('khách trùng MST đã nối đối tác khác thì giữ nguyên', async () => {
    const sameTax = { id: 'c2', businessPartnerId: 'p9' };
    const { service, saved } = setup({ scope, partner, sameTax });
    expect(await service.syncFromPartner('p1')).toBe(sameTax);
    expect(saved).toHaveLength(0);
  });

  it('chưa có khách thì tạo mới và ghi mã riêng vào dòng phân hệ', async () => {
    const { service, saved } = setup({ scope: { ...scope }, partner });
    await service.syncFromPartner('p1');
    expect(saved[0].entity).toBe(GarageCustomer);
    expect(saved[0].value).toMatchObject({
      code: 'KHG-0009',
      name: 'Công ty A',
      customerType: GarageCustomerType.COMPANY,
      taxCode: '0312345678',
      businessPartnerId: 'p1',
    });
    expect(saved[0].value.phone).toBeTruthy();
    expect(saved[1]).toEqual({
      entity: BusinessPartnerScope,
      value: expect.objectContaining({ localCode: 'KHG-0009' }),
    });
  });

  it('vai trò nhà cung cấp tạo khách loại nhà cung cấp; số điện thoại đã có người dùng thì bỏ trống', async () => {
    const { service, saved } = setup({
      scope: { ...scope, role: 'VENDOR', localCode: 'NCC-1' },
      partner: { ...partner, taxCode: null },
      samePhone: { id: 'c5' },
    });
    await service.syncFromPartner('p1');
    expect(saved).toHaveLength(1);
    expect(saved[0].value).toMatchObject({
      customerType: GarageCustomerType.SUPPLIER,
      phone: null,
    });
  });
});
