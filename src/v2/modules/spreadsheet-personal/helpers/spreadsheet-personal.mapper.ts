import { SpreadsheetPersonalEntity } from '../entities';
import type {
  SpreadsheetPersonalResponseDto,
  SpreadsheetPersonalSummaryDto,
} from '../dto';
import type { CreateSpreadsheetPersonalDto } from '../dto';
import type { UpdateSpreadsheetPersonalDto } from '../dto';

export function toSpreadsheetSummaryDto(
  entity: SpreadsheetPersonalEntity,
): SpreadsheetPersonalSummaryDto {
  const sheets = Array.isArray(entity.sheets) ? entity.sheets : [];
  return {
    id: entity.id,
    title: entity.title,
    description: entity.description ?? null,
    activeSheetId: entity.activeSheetId ?? null,
    sheetCount: sheets.length,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    isDeleted: Boolean(entity.isDeleted),
  };
}

export function toSpreadsheetResponseDto(
  entity: SpreadsheetPersonalEntity,
): SpreadsheetPersonalResponseDto {
  const sheets = Array.isArray(entity.sheets) ? entity.sheets : [];
  return {
    ...toSpreadsheetSummaryDto(entity),
    sheets,
    extraData:
      entity.extraData && typeof entity.extraData === 'object'
        ? entity.extraData
        : {},
  };
}

export function toSpreadsheetEntityFields(
  dto: CreateSpreadsheetPersonalDto | UpdateSpreadsheetPersonalDto,
): Partial<SpreadsheetPersonalEntity> {
  const fields: Partial<SpreadsheetPersonalEntity> = {};
  if (dto.title !== undefined) fields.title = dto.title.trim();
  if (dto.description !== undefined) fields.description = dto.description;
  if (dto.activeSheetId !== undefined) fields.activeSheetId = dto.activeSheetId;
  if (dto.sheets !== undefined) fields.sheets = dto.sheets;
  return fields;
}
