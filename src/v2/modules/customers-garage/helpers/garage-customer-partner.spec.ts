import type { EntityManager } from 'typeorm';

import {
  BusinessPartner,
  BusinessPartnerScope,
} from '@/v2/core/data/business-partners';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';
import { ensurePartnerForGarageCustomer } from './garage-customer-partner';

describe('ensurePartnerForGarageCustomer', () => {
  const customer = (over: Partial<GarageCustomer> = {}) =>
    ({
      id: 'c1',
      code: 'KHG-0001',
      name: 'Nguyễn Văn A',
      phone: '84912345678',
      email: null,
      address: null,
      taxCode: null,
      customerType: GarageCustomerType.INDIVIDUAL,
      businessPartnerId: null,
      ...over,
    }) as GarageCustomer;

  const manager = (found: {
    byTax?: Partial<BusinessPartner>;
    byCode?: Partial<BusinessPartner>;
    scope?: Partial<BusinessPartnerScope>;
  }) => {
    const saved: Array<{ entity: unknown; value: Record<string, unknown> }> =
      [];
    const m = {
      findOne: jest.fn((entity: unknown, options: { where: object }) => {
        if (entity === BusinessPartnerScope) return found.scope ?? null;
        return 'taxCode' in options.where
          ? (found.byTax ?? null)
          : (found.byCode ?? null);
      }),
      create: jest.fn((_entity: unknown, value: object) => value),
      save: jest.fn((entity: unknown, value: Record<string, unknown>) => {
        saved.push({ entity, value });
        return entity === BusinessPartner ? { id: 'p-new', ...value } : value;
      }),
    };
    return { m: m as unknown as EntityManager, saved, mock: m };
  };

  it('khách đã nối danh mục gốc thì không làm gì', async () => {
    const { m, mock } = manager({});
    await ensurePartnerForGarageCustomer(
      m,
      customer({ businessPartnerId: 'p1' }),
    );
    expect(mock.findOne).not.toHaveBeenCalled();
  });

  it('khách mới: tạo đối tác giữ mã khách, thêm phân hệ Garage và nối lại', async () => {
    const { m, saved } = manager({});
    const result = await ensurePartnerForGarageCustomer(m, customer());
    expect(saved[0]).toMatchObject({
      entity: BusinessPartner,
      value: {
        code: 'KHG-0001',
        partnerType: 'CUSTOMER',
        name: 'Nguyễn Văn A',
      },
    });
    expect(saved[1]).toMatchObject({
      entity: BusinessPartnerScope,
      value: { groupKey: 'GARAGE', role: 'CUSTOMER', localCode: 'KHG-0001' },
    });
    expect(result.businessPartnerId).toBe('p-new');
  });

  it('trùng MST với đối tác sẵn có: nối vào đối tác đó, không tạo bản trùng', async () => {
    const { m, saved } = manager({
      byTax: { id: 'p-tax' },
      scope: { id: 's1' },
    });
    const result = await ensurePartnerForGarageCustomer(
      m,
      customer({
        taxCode: '0312345678',
        customerType: GarageCustomerType.COMPANY,
      }),
    );
    expect(result.businessPartnerId).toBe('p-tax');
    expect(saved.map((row) => row.entity)).toEqual([GarageCustomer]);
  });

  it('nhà cung cấp của Garage thành đối tác loại VENDOR; mã đã có ở danh mục gốc thì thêm hậu tố', async () => {
    const { m, saved } = manager({ byCode: { id: 'other' } });
    await ensurePartnerForGarageCustomer(
      m,
      customer({ customerType: GarageCustomerType.SUPPLIER }),
    );
    expect(saved[0].value).toMatchObject({
      code: 'KHG-0001-G',
      partnerType: 'VENDOR',
    });
    expect(saved[1].value).toMatchObject({ role: 'VENDOR' });
  });
});
