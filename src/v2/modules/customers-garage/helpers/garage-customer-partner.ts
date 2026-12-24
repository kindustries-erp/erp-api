import { EntityManager } from 'typeorm';

import {
  BusinessPartner,
  BusinessPartnerScope,
  type PartnerScopeRole,
} from '@/v2/core/data/business-partners';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';

export const GARAGE_SCOPE_GROUP = 'GARAGE' as const;
const GARAGE = GARAGE_SCOPE_GROUP;
const VENDOR_TYPES: ReadonlySet<GarageCustomerType> = new Set([
  GarageCustomerType.SUPPLIER,
  GarageCustomerType.OUTSOURCE,
]);

const roleOf = (type: GarageCustomerType): PartnerScopeRole =>
  VENDOR_TYPES.has(type) ? 'VENDOR' : 'CUSTOMER';

/**
 * Khách tạo trong Garage phải có mặt ở danh mục đối tác gốc. Gọi trong transaction đang ghi khách:
 * khách đã nối thì thôi; có MST trùng đối tác sẵn có thì nối vào đối tác đó; còn lại tạo đối tác mới giữ mã
 * của khách. Đối tác luôn có dòng phân hệ Garage.
 */
export async function ensurePartnerForGarageCustomer(
  m: EntityManager,
  customer: GarageCustomer,
): Promise<GarageCustomer> {
  if (customer.businessPartnerId) return customer;
  const role = roleOf(customer.customerType);
  let partner = customer.taxCode
    ? await m.findOne(BusinessPartner, {
        where: { taxCode: customer.taxCode, isDeleted: false },
      })
    : null;
  if (!partner) {
    const codeTaken = await m.findOne(BusinessPartner, {
      where: { code: customer.code, isDeleted: false },
    });
    partner = await m.save(
      BusinessPartner,
      m.create(BusinessPartner, {
        code: codeTaken ? `${customer.code}-G` : customer.code,
        name: customer.name,
        partnerType: role === 'VENDOR' ? 'VENDOR' : 'CUSTOMER',
        taxCode: customer.taxCode,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        status: 'ACTIVE',
        isDeleted: false,
        extraData: { createdFrom: GARAGE },
      }),
    );
  }
  const scoped = await m.findOne(BusinessPartnerScope, {
    where: { partnerId: partner.id, groupKey: GARAGE, isDeleted: false },
  });
  if (!scoped) {
    await m.save(
      BusinessPartnerScope,
      m.create(BusinessPartnerScope, {
        partnerId: partner.id,
        groupKey: GARAGE,
        role,
        accountKey: null,
        localCode: customer.code,
        extraData: {},
      }),
    );
  }
  customer.businessPartnerId = partner.id;
  return m.save(GarageCustomer, customer);
}
