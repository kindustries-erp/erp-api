import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import {
  BusinessPartner,
  BusinessPartnerScope,
} from '@/v2/core/data/business-partners';

import { GarageCustomer } from '../entities/garage-customer.entity';
import {
  GarageCustomerType,
  TAX_CODE_PATTERN,
} from '../enums/garage-customer-type.enum';
import { GARAGE_SCOPE_GROUP } from '../helpers/garage-customer-partner';
import {
  normalizeVnPhone,
  toNameSearch,
} from '../helpers/garage-customer-phone';
import { nextGarageCustomerCode } from './garage-customer-resolver.service';

const GARAGE = GARAGE_SCOPE_GROUP;

/**
 * Chiều ngược: đối tác ở danh mục gốc được gắn phân hệ Garage thì có khách trong Garage.
 * Đã có khách nối tới đối tác thì thôi; khách Garage chưa nối mà trùng MST thì nối; còn lại tạo khách mới.
 */
@Injectable()
export class GaragePartnerBridgeService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  syncFromPartner(partnerId: string): Promise<GarageCustomer | null> {
    return this.dataSource.transaction(async (m) => {
      const scope = await m.findOne(BusinessPartnerScope, {
        where: { partnerId, groupKey: GARAGE, isDeleted: false },
      });
      const partner = await m.findOne(BusinessPartner, {
        where: { id: partnerId, isDeleted: false },
      });
      if (!scope || !partner) return null;
      const linked = await m.findOne(GarageCustomer, {
        where: { businessPartnerId: partnerId, isDeleted: false },
      });
      if (linked) return linked;

      const taxCode =
        partner.taxCode && TAX_CODE_PATTERN.test(partner.taxCode)
          ? partner.taxCode
          : null;
      const sameTax = taxCode
        ? await m.findOne(GarageCustomer, {
            where: { taxCode, isDeleted: false },
          })
        : null;
      if (sameTax) {
        // Khách Garage đã nối đối tác khác thì giữ nguyên, không cướp liên kết.
        if (sameTax.businessPartnerId) return sameTax;
        sameTax.businessPartnerId = partnerId;
        return m.save(GarageCustomer, sameTax);
      }

      const phone = normalizeVnPhone(partner.phone);
      const phoneTaken = phone
        ? await m.findOne(GarageCustomer, {
            where: { phone, isDeleted: false },
          })
        : null;
      const customerType =
        scope.role === 'VENDOR'
          ? GarageCustomerType.SUPPLIER
          : taxCode
            ? GarageCustomerType.COMPANY
            : GarageCustomerType.INDIVIDUAL;
      const code = await nextGarageCustomerCode(m);
      const created = await m.save(
        GarageCustomer,
        m.create(GarageCustomer, {
          code,
          name: partner.name,
          nameSearch: toNameSearch(partner.name),
          phone: phone && !phoneTaken ? phone : null,
          email: partner.email,
          address: partner.address,
          customerType,
          taxCode:
            customerType === GarageCustomerType.INDIVIDUAL ? null : taxCode,
          businessPartnerId: partnerId,
          isDeleted: false,
        }),
      );
      if (!scope.localCode) {
        scope.localCode = code;
        await m.save(BusinessPartnerScope, scope);
      }
      return created;
    });
  }
}
