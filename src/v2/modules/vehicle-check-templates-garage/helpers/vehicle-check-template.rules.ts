import { BadRequestException } from '@nestjs/common';

import type {
  VehicleCheckSectionResponseDto,
  VehicleCheckTemplateResponseDto,
  VehicleCheckTemplateTreeDto,
} from '../dto/vehicle-check-template.dto';
import { VehicleCheckTemplateGarage } from '../entities/vehicle-check-template.entity';
import {
  CheckResult,
  CheckResultType,
  CheckTemplateKind,
  RESULTS_BY_TYPE,
  VehicleBodyType,
} from '../entities/vehicle-check-template.enums';

type TemplateShape = Pick<
  VehicleCheckTemplateGarage,
  'kind' | 'parentId' | 'resultType'
>;

/**
 * Ràng buộc cấu trúc cây (lặp lại CHECK của DB để trả 400 rõ ràng):
 * ITEM phải có khối cha; SECTION, PHOTO_ANGLE ở gốc; SECTION phải có kiểu kết quả.
 */
export function assertTemplateShape(row: TemplateShape): void {
  if (row.kind === CheckTemplateKind.ITEM && !row.parentId) {
    throw new BadRequestException('Hạng mục phải thuộc một khối');
  }
  if (row.kind !== CheckTemplateKind.ITEM && row.parentId) {
    throw new BadRequestException('Chỉ hạng mục mới có khối cha');
  }
  if (row.kind === CheckTemplateKind.SECTION && !row.resultType) {
    throw new BadRequestException('Khối phải có kiểu kết quả');
  }
}

/** Kết quả chọn sẵn của hạng mục phải hợp với kiểu kết quả của khối. */
export function assertDefaultResult(
  defaultResult: CheckResult | null | undefined,
  sectionResultType: CheckResultType | null,
): void {
  if (!defaultResult || !sectionResultType) return;
  if (!RESULTS_BY_TYPE[sectionResultType].includes(defaultResult)) {
    throw new BadRequestException(
      `Kết quả chọn sẵn ${defaultResult} không hợp với khối kiểu ${sectionResultType}`,
    );
  }
}

/** Dòng áp dụng cho kiểu xe: `bodyTypes` rỗng là mọi kiểu xe. */
export function appliesToBodyType(
  row: Pick<VehicleCheckTemplateGarage, 'bodyTypes'>,
  bodyType?: VehicleBodyType,
): boolean {
  if (!bodyType) return true;
  return !row.bodyTypes?.length || row.bodyTypes.includes(bodyType);
}

export function byOrder(
  a: Pick<VehicleCheckTemplateGarage, 'sortOrder' | 'name'>,
  b: Pick<VehicleCheckTemplateGarage, 'sortOrder' | 'name'>,
): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi');
}

export function toTemplateResponse(
  row: VehicleCheckTemplateGarage,
): VehicleCheckTemplateResponseDto {
  return {
    id: row.id,
    kind: row.kind,
    parentId: row.parentId,
    code: row.code,
    name: row.name,
    resultType: row.resultType,
    allowOtherNote: row.allowOtherNote,
    bodyTypes: row.bodyTypes ?? [],
    icon: row.icon,
    defaultResult: row.defaultResult,
    requirePhotoWhenNg: row.requirePhotoWhenNg,
    isRequired: row.isRequired,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    isSystem: row.isSystem,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/**
 * Dựng cây từ danh sách phẳng (đã lọc xóa mềm). Lọc kiểu xe áp cho hạng mục và góc chụp;
 * hạng mục mồ côi (khối cha không có trong danh sách) bị bỏ.
 */
export function buildTemplateTree(
  rows: VehicleCheckTemplateGarage[],
  bodyType?: VehicleBodyType,
): VehicleCheckTemplateTreeDto {
  const sorted = [...rows].sort(byOrder);
  const sections: VehicleCheckSectionResponseDto[] = sorted
    .filter((r) => r.kind === CheckTemplateKind.SECTION)
    .map((r) => ({ ...toTemplateResponse(r), items: [] }));
  const sectionById = new Map(sections.map((s) => [s.id, s]));

  for (const row of sorted) {
    if (row.kind !== CheckTemplateKind.ITEM) continue;
    if (!appliesToBodyType(row, bodyType)) continue;
    sectionById.get(row.parentId ?? '')?.items.push(toTemplateResponse(row));
  }

  const photoAngles = sorted
    .filter(
      (r) =>
        r.kind === CheckTemplateKind.PHOTO_ANGLE &&
        appliesToBodyType(r, bodyType),
    )
    .map(toTemplateResponse);

  return { sections, photoAngles };
}
