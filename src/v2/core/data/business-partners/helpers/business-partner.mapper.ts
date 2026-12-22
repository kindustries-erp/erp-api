import { BusinessPartner } from '../entities/business-partner.entity';
import { CreateBusinessPartnerDto } from '../dto/create-business-partner.dto';
import { BusinessPartnerResponseDto } from '../dto/business-partner-response.dto';

/** Chuyển entity sang response DTO. Hàm thuần, không gọi DB. */
export function toBusinessPartnerResponse(
  entity: BusinessPartner,
): BusinessPartnerResponseDto {
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    code: entity.code ?? undefined,
    name: entity.name,
    displayName: entity.displayName ?? undefined,
    partnerType: entity.partnerType,
    taxCode: entity.taxCode ?? undefined,
    phone: entity.phone ?? undefined,
    email: entity.email ?? undefined,
    address: entity.address ?? undefined,
    contactName: entity.contactName ?? undefined,
    status: entity.status,
    notes: entity.notes ?? undefined,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

/**
 * Chuyển dữ liệu DTO sang dạng ghi vào entity.
 * Bỏ các key `undefined` để cập nhật một phần không ghi đè giá trị cũ.
 */
export function toBusinessPartnerEntityFields(
  dto: Partial<CreateBusinessPartnerDto>,
): Partial<BusinessPartner> {
  return omitUndefined<Partial<BusinessPartner>>({
    code: dto.code,
    name: dto.name,
    displayName: dto.displayName,
    partnerType: dto.partnerType,
    taxCode: dto.taxCode,
    phone: dto.phone,
    email: dto.email,
    address: dto.address,
    contactName: dto.contactName,
    status: dto.status,
    notes: dto.notes,
  });
}

function omitUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}
