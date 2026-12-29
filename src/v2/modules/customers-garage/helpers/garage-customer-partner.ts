import { EntityManager, IsNull } from 'typeorm';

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

const textOf = (value: unknown): string | null =>
  (typeof value === 'string' && value.trim()) || null;

/**
 * Khóa của khách trong phân hệ Garage, cũng là khóa khách trên phiếu cũ: tài khoản và mã KGara gốc nếu khách
 * có lưu (mã hiện tại của khách `OJ` khác mã trên phiếu), không thì mã khách và không có tài khoản.
 */
export function garageCustomerScopeKey(
  customer: Pick<GarageCustomer, 'code' | 'extraData'>,
): { accountKey: string | null; localCode: string } {
  const accountKey = textOf(customer.extraData?.kgaraAccountKey);
  const localCode = textOf(customer.extraData?.kgaraCode);
  return accountKey && localCode
    ? { accountKey, localCode }
    : { accountKey: null, localCode: customer.code };
}

/** Đối tác đang giữ khóa của khách (tạo từ phiếu trước đó), không có hoặc đã xóa thì `null`. */
async function partnerOfScopeKey(
  m: EntityManager,
  key: { accountKey: string | null; localCode: string },
): Promise<BusinessPartner | null> {
  const owner = await m.findOne(BusinessPartnerScope, {
    where: {
      groupKey: GARAGE,
      accountKey: key.accountKey ?? IsNull(),
      localCode: key.localCode,
      isDeleted: false,
    },
  });
  if (!owner) return null;
  return m.findOne(BusinessPartner, {
    where: { id: owner.partnerId, isDeleted: false },
  });
}

/**
 * Khách tạo trong Garage phải có mặt ở danh mục đối tác gốc. Gọi trong transaction đang ghi khách:
 * khách đã nối thì thôi; đã có đối tác giữ khóa của khách hoặc trùng MST thì nối vào đối tác đó; còn lại tạo
 * đối tác mới giữ mã của khách. Đối tác luôn có dòng phân hệ Garage.
 * Script theo lô dùng cùng quy tắc: `garage-customer-link.sql.ts`.
 */
export async function ensurePartnerForGarageCustomer(
  m: EntityManager,
  customer: GarageCustomer,
): Promise<GarageCustomer> {
  if (customer.businessPartnerId) return customer;
  const role = roleOf(customer.customerType);
  const key = garageCustomerScopeKey(customer);
  let partner = await partnerOfScopeKey(m, key);
  if (!partner && customer.taxCode) {
    partner = await m.findOne(BusinessPartner, {
      where: { taxCode: customer.taxCode, isDeleted: false },
    });
  }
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
        accountKey: key.accountKey,
        localCode: key.localCode,
        extraData: {},
      }),
    );
  }
  customer.businessPartnerId = partner.id;
  return m.save(GarageCustomer, customer);
}
