import type { EntityManager } from 'typeorm';

import {
  BusinessPartner,
  BusinessPartnerScope,
} from '@/v2/core/data/business-partners';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';
import {
  ensurePartnerForGarageCustomer,
  garageCustomerScopeKey,
} from './garage-customer-partner';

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
    byId?: Partial<BusinessPartner>;
    scope?: Partial<BusinessPartnerScope>;
    /** Dòng phân hệ đang giữ khóa tài khoản + mã của khách. */
    keyOwner?: Partial<BusinessPartnerScope>;
  }) => {
    const saved: Array<{ entity: unknown; value: Record<string, unknown> }> =
      [];
    const m = {
      findOne: jest.fn((entity: unknown, options: { where: object }) => {
        if (entity === BusinessPartnerScope)
          return (
            ('localCode' in options.where ? found.keyOwner : found.scope) ??
            null
          );
        if ('id' in options.where) return found.byId ?? null;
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

  it('khách có tài khoản và mã KGara gốc: phân hệ giữ đúng khóa trên phiếu cũ', async () => {
    const { m, saved } = manager({});
    await ensurePartnerForGarageCustomer(
      m,
      customer({
        code: 'KHG-0009',
        extraData: { kgaraAccountKey: 'OJ', kgaraCode: 'KH00012' },
      }),
    );
    expect(saved[0].value).toMatchObject({ code: 'KHG-0009' });
    expect(saved[1].value).toMatchObject({
      accountKey: 'OJ',
      localCode: 'KH00012',
    });
  });

  it('khóa đã có đối tác giữ (tạo từ phiếu trước đó): nối vào đó, không tạo thêm', async () => {
    const { m, saved } = manager({
      keyOwner: { partnerId: 'p-case' },
      byId: { id: 'p-case' },
      scope: { id: 's1' },
    });
    const result = await ensurePartnerForGarageCustomer(m, customer());
    expect(result.businessPartnerId).toBe('p-case');
    expect(saved.map((row) => row.entity)).toEqual([GarageCustomer]);
  });

  it('khóa thiếu một nửa (chỉ có tài khoản hoặc chỉ có mã) thì dùng mã khách', () => {
    expect(
      garageCustomerScopeKey({
        code: 'KHG-1',
        extraData: { kgaraAccountKey: 'OJ' },
      }),
    ).toEqual({ accountKey: null, localCode: 'KHG-1' });
  });
});
