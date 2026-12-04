import { BadRequestException } from '@nestjs/common';

import type { VehicleCheckTemplateTreeDto } from '@/v2/modules/vehicle-check-templates-garage/dto/vehicle-check-template.dto';
import {
  CheckResult,
  CheckResultType,
  RESULTS_BY_TYPE,
} from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import type { ReceptionCheckResultDto } from '../dto/vehicle-reception-checks.dto';
import type { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import { ReceptionStage } from '../entities/vehicle-reception.enums';

export type CheckSeed = Pick<
  VehicleReceptionCheckGarage,
  | 'stage'
  | 'itemId'
  | 'sectionCode'
  | 'sectionName'
  | 'resultType'
  | 'itemCode'
  | 'itemName'
  | 'result'
  | 'note'
  | 'requirePhotoWhenNg'
  | 'sortOrder'
>;

/**
 * Checklist lần nhận từ cấu hình đang bật (đã lọc kiểu xe), lưu lại tên khối và hạng mục.
 * `sortOrder` liên tục theo thứ tự khối rồi hạng mục. Mã hạng mục trùng giữa các khối: giữ dòng đầu.
 */
export function buildReceptionChecks(
  tree: VehicleCheckTemplateTreeDto,
): CheckSeed[] {
  const seeds: CheckSeed[] = [];
  const seen = new Set<string>();
  for (const section of tree.sections) {
    for (const item of section.items) {
      if (seen.has(item.code)) continue;
      seen.add(item.code);
      seeds.push({
        stage: ReceptionStage.RECEPTION,
        itemId: item.id,
        sectionCode: section.code,
        sectionName: section.name,
        resultType: section.resultType ?? CheckResultType.OK_NG,
        itemCode: item.code,
        itemName: item.name,
        result: item.defaultResult ?? null,
        note: null,
        requirePhotoWhenNg: item.requirePhotoWhenNg,
        sortOrder: seeds.length + 1,
      });
    }
  }
  return seeds;
}

/** Checklist lần giao: cùng bộ hạng mục đã lưu lúc nhận, kết quả để trống. */
export function buildDeliveryChecks(
  receptionChecks: ReadonlyArray<CheckSeed>,
): CheckSeed[] {
  return receptionChecks
    .filter((c) => c.stage === ReceptionStage.RECEPTION)
    .map((c) => ({
      ...pickSeed(c),
      stage: ReceptionStage.DELIVERY,
      result: null,
      note: null,
    }));
}

/**
 * Áp kết quả gửi lên vào các dòng của một lần kiểm. Mã không thuộc phiếu hoặc kết quả sai kiểu khối: 400.
 * Trả các dòng đã đổi.
 */
export function applyCheckResults<T extends CheckSeed>(
  rows: T[],
  inputs: ReadonlyArray<ReceptionCheckResultDto>,
): T[] {
  const byCode = new Map(rows.map((r) => [r.itemCode, r]));
  const changed: T[] = [];
  for (const input of inputs) {
    const row = byCode.get(input.itemCode);
    if (!row) {
      throw new BadRequestException(
        `Hạng mục ${input.itemCode} không có trong phiếu`,
      );
    }
    if (input.result !== undefined) {
      const allowed = RESULTS_BY_TYPE[row.resultType as CheckResultType] ?? [];
      if (input.result !== null && !allowed.includes(input.result)) {
        throw new BadRequestException(
          `Kết quả ${input.result} không hợp với hạng mục ${row.itemName}`,
        );
      }
      row.result = input.result;
    }
    if (input.note !== undefined) row.note = input.note?.trim() || null;
    changed.push(row);
  }
  return changed;
}

export interface PhotoRef {
  angle: string;
  checkId: string | null;
}

export interface MissingPhotos {
  angles: string[];
  items: string[];
}

/**
 * Ảnh còn thiếu trước khi nhận xe: góc bắt buộc (Setting) chưa có ảnh,
 * và hạng mục NG có cờ bắt buộc ảnh mà chưa có ảnh gắn vào.
 */
export function findMissingPhotos(
  requiredAngles: ReadonlyArray<{ code: string; name: string }>,
  checks: ReadonlyArray<
    Pick<
      VehicleReceptionCheckGarage,
      'id' | 'itemName' | 'result' | 'requirePhotoWhenNg'
    >
  >,
  photos: ReadonlyArray<PhotoRef>,
): MissingPhotos {
  const angleTaken = new Set(photos.map((p) => p.angle));
  const checkTaken = new Set(photos.map((p) => p.checkId).filter(Boolean));
  return {
    angles: requiredAngles
      .filter((a) => !angleTaken.has(a.code))
      .map((a) => a.name),
    items: checks
      .filter(
        (c) =>
          c.requirePhotoWhenNg &&
          c.result === CheckResult.NG &&
          !checkTaken.has(c.id),
      )
      .map((c) => c.itemName),
  };
}

function pickSeed(c: CheckSeed): CheckSeed {
  return {
    stage: c.stage,
    itemId: c.itemId,
    sectionCode: c.sectionCode,
    sectionName: c.sectionName,
    resultType: c.resultType,
    itemCode: c.itemCode,
    itemName: c.itemName,
    result: c.result,
    note: c.note,
    requirePhotoWhenNg: c.requirePhotoWhenNg,
    sortOrder: c.sortOrder,
  };
}
