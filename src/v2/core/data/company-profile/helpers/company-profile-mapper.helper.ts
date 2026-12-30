import type { BaseCompanyProfileEntity } from '../entities/base-company-profile.entity';
import type { BaseUpdateCompanyProfileDto } from '../dto/base-update-company-profile.dto';
import type { BaseCompanyProfileResponseDto } from '../dto/base-company-profile-response.dto';

function normalizeOptionalString(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function toCompanyProfileResponse(
  entity: BaseCompanyProfileEntity,
): BaseCompanyProfileResponseDto {
  return {
    id: entity.id,
    companyName: entity.companyName,
    shortName: entity.shortName ?? null,
    taxCode: entity.taxCode ?? null,
    address: entity.address ?? null,
    mobiPhone: entity.mobiPhone ?? null,
    email: entity.email ?? null,
    note: entity.note ?? null,
    logo: entity.logo ?? null,
    documentLogo: entity.documentLogo ?? null,
    extraData:
      entity.extraData && typeof entity.extraData === 'object'
        ? entity.extraData
        : {},
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toCompanyProfileUpdateFields(
  dto: BaseUpdateCompanyProfileDto,
): Partial<BaseCompanyProfileEntity> {
  const fields: Partial<BaseCompanyProfileEntity> = {};
  if (dto.companyName !== undefined) {
    const trimmed = dto.companyName.trim();
    if (trimmed) fields.companyName = trimmed;
  }
  const shortName = normalizeOptionalString(dto.shortName);
  if (shortName !== undefined) fields.shortName = shortName;

  const taxCode = normalizeOptionalString(dto.taxCode);
  if (taxCode !== undefined) fields.taxCode = taxCode;

  const address = normalizeOptionalString(dto.address);
  if (address !== undefined) fields.address = address;

  const mobiPhone = normalizeOptionalString(dto.mobiPhone);
  if (mobiPhone !== undefined) fields.mobiPhone = mobiPhone;

  const email = normalizeOptionalString(dto.email);
  if (email !== undefined) fields.email = email;

  const note = normalizeOptionalString(dto.note);
  if (note !== undefined) fields.note = note;

  const logo = normalizeOptionalString(dto.logo);
  if (logo !== undefined) fields.logo = logo;

  const documentLogo = normalizeOptionalString(dto.documentLogo);
  if (documentLogo !== undefined) fields.documentLogo = documentLogo;

  return fields;
}
