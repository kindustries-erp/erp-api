import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { GarageCustomer } from '@/v2/modules/garage-customers/entities/garage-customer.entity';
import { GarageCustomerResolverService } from '@/v2/modules/garage-customers/services/garage-customer-resolver.service';
import { CaseOrigin } from '../entities/case-garage.enums';

type CaseCustomerInput = {
  customerPhone?: string | null;
  customerId?: string | null;
  customerName?: string | null;
};

/**
 * Khách garage của phiếu dịch vụ khi tạo/sửa (trong transaction):
 * - Không gửi SĐT lẫn khách: giữ nguyên (sửa phiếu khác trường, hoặc luồng nội bộ không có SĐT).
 * - Gửi SĐT rỗng: 400 (không được xóa SĐT).
 * - Còn lại: tìm/tạo khách theo SĐT. Tên khách mới lấy theo tên trên phiếu.
 * Trả `null` khi không đổi khách; ngược lại trả khách và các field cần ghi lên phiếu.
 * Phiếu KGara không ghi đè mã khách (mã là định danh KGara).
 */
export async function resolveCaseCustomer(
  m: EntityManager,
  resolver: GarageCustomerResolverService,
  dto: CaseCustomerInput,
  current: { origin: CaseOrigin; customerName: string | null } | null,
  actorId?: string | null,
): Promise<{
  customer: GarageCustomer;
  fields: Record<string, string>;
} | null> {
  if (dto.customerPhone === undefined && dto.customerId === undefined)
    return null;
  if (dto.customerPhone === null || dto.customerPhone === '') {
    throw new BadRequestException('Không được xóa số điện thoại khách');
  }
  const customer = await resolver.resolve(m, {
    phone: dto.customerPhone,
    name: dto.customerName ?? current?.customerName ?? '',
    actorId,
    expectedId: dto.customerId,
  });
  const fields: Record<string, string> = {
    customerId: customer.id,
    customerPhone: customer.phone,
  };
  if (current?.origin !== CaseOrigin.KGARA_SYNC)
    fields.customerCode = customer.code;
  if (!(dto.customerName ?? current?.customerName))
    fields.customerName = customer.name;
  return { customer, fields };
}
