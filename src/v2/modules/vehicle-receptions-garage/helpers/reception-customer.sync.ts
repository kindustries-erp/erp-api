import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { GarageCustomerResolverService } from '@/v2/modules/garage-customers/services/garage-customer-resolver.service';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';

type CustomerInput = {
  customerPhone?: string | null;
  customerId?: string | null;
  caseId?: string | null;
};
type HeaderCustomer = Pick<
  VehicleReceptionGarage,
  'customerId' | 'customerPhone' | 'caseId'
>;

/** Bản chụp khách và RO của phiếu trước khi áp DTO sửa. */
export const snapshotCustomer = (h: HeaderCustomer): HeaderCustomer => ({
  customerId: h.customerId,
  customerPhone: h.customerPhone,
  caseId: h.caseId,
});

/**
 * Gắn khách garage cho phiếu tiếp nhận (gọi sau khi đã áp DTO lên `header`, trong transaction):
 * - Tìm/tạo khách theo SĐT khi phiếu chưa có khách, đổi SĐT hoặc đổi khách đã chọn.
 *   Phiếu cũ thiếu SĐT hợp lệ thì resolver trả 400 (bắt nhập lại SĐT).
 * - Mã và SĐT trên phiếu lấy theo khách; tên giữ theo phiếu (sửa tên chỉ đổi trên phiếu).
 * Trả `true` khi cần nối khách với RO: gọi `linkReceptionCase` SAU khi lưu phiếu
 * (để phiếu đang sửa trong DB đã mang khách mới, không bị tính là xung đột).
 */
export async function syncReceptionCustomer(
  m: EntityManager,
  resolver: GarageCustomerResolverService,
  header: VehicleReceptionGarage,
  dto: CustomerInput,
  before: HeaderCustomer | null,
  actorId?: string,
): Promise<boolean> {
  if (dto.customerPhone === null || dto.customerPhone === '') {
    throw new BadRequestException('Không được xóa số điện thoại khách');
  }
  const phoneChanged =
    dto.customerPhone !== undefined &&
    dto.customerPhone !== before?.customerPhone;
  const pickedOther =
    dto.customerId !== undefined && dto.customerId !== before?.customerId;
  const needResolve = !before?.customerId || phoneChanged || pickedOther;

  if (needResolve) {
    const customer = await resolver.resolve(m, {
      phone: header.customerPhone,
      name: header.customerName,
      actorId,
      expectedId: dto.customerId,
    });
    header.customerId = customer.id;
    header.customerCode = customer.code;
    header.customerPhone = customer.phone;
  }

  const caseChanged = dto.caseId !== undefined && dto.caseId !== before?.caseId;
  return !!header.caseId && !!header.customerId && (needResolve || caseChanged);
}

/** Nối khách của phiếu với RO và các phiếu tiếp nhận cùng RO; hai khách khác nhau thì 400. */
export function linkReceptionCase(
  m: EntityManager,
  resolver: GarageCustomerResolverService,
  saved: VehicleReceptionGarage,
): Promise<void> {
  if (!saved.caseId || !saved.customerId) return Promise.resolve();
  return resolver.linkCase(m, saved.caseId, {
    id: saved.customerId,
    code: saved.customerCode ?? '',
    name: saved.customerName,
    phone: saved.customerPhone ?? '',
  });
}
