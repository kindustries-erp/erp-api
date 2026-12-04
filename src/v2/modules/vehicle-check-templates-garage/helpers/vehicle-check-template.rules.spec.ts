import { BadRequestException } from '@nestjs/common';

import { VehicleCheckTemplateGarage } from '../entities/vehicle-check-template.entity';
import {
  CheckResult,
  CheckResultType,
  CheckTemplateKind,
  VehicleBodyType,
} from '../entities/vehicle-check-template.enums';
import {
  appliesToBodyType,
  assertDefaultResult,
  assertTemplateShape,
  buildTemplateTree,
} from './vehicle-check-template.rules';

const row = (
  partial: Partial<VehicleCheckTemplateGarage>,
): VehicleCheckTemplateGarage =>
  ({
    id: partial.code ?? 'x',
    kind: CheckTemplateKind.ITEM,
    parentId: null,
    name: partial.code ?? 'x',
    resultType: null,
    allowOtherNote: false,
    bodyTypes: [],
    icon: null,
    defaultResult: null,
    requirePhotoWhenNg: false,
    isRequired: false,
    sortOrder: 0,
    isActive: true,
    isSystem: false,
    updatedAt: new Date('2026-12-03T00:00:00Z'),
    ...partial,
  }) as VehicleCheckTemplateGarage;

describe('vehicle-check-template.rules', () => {
  describe('assertTemplateShape', () => {
    it('ITEM thiếu khối cha, SECTION thiếu kiểu kết quả, gốc có cha đều 400', () => {
      expect(() =>
        assertTemplateShape({
          kind: CheckTemplateKind.ITEM,
          parentId: null,
          resultType: null,
        }),
      ).toThrow(BadRequestException);
      expect(() =>
        assertTemplateShape({
          kind: CheckTemplateKind.SECTION,
          parentId: null,
          resultType: null,
        }),
      ).toThrow(BadRequestException);
      expect(() =>
        assertTemplateShape({
          kind: CheckTemplateKind.PHOTO_ANGLE,
          parentId: 's1',
          resultType: null,
        }),
      ).toThrow(BadRequestException);
    });

    it('cấu trúc đúng thì không lỗi', () => {
      expect(() =>
        assertTemplateShape({
          kind: CheckTemplateKind.SECTION,
          parentId: null,
          resultType: CheckResultType.OK_NG,
        }),
      ).not.toThrow();
      expect(() =>
        assertTemplateShape({
          kind: CheckTemplateKind.ITEM,
          parentId: 's1',
          resultType: null,
        }),
      ).not.toThrow();
    });
  });

  it('assertDefaultResult: YES trong khối OK_NG thì 400, OK thì hợp lệ', () => {
    expect(() =>
      assertDefaultResult(CheckResult.YES, CheckResultType.OK_NG),
    ).toThrow(BadRequestException);
    expect(() =>
      assertDefaultResult(CheckResult.OK, CheckResultType.OK_NG),
    ).not.toThrow();
    expect(() =>
      assertDefaultResult(null, CheckResultType.CHECK),
    ).not.toThrow();
  });

  it('appliesToBodyType: mảng rỗng là mọi kiểu xe', () => {
    expect(appliesToBodyType({ bodyTypes: [] }, VehicleBodyType.MINIVAN)).toBe(
      true,
    );
    expect(
      appliesToBodyType(
        { bodyTypes: [VehicleBodyType.SEDAN_4D] },
        VehicleBodyType.MINIVAN,
      ),
    ).toBe(false);
    expect(appliesToBodyType({ bodyTypes: [VehicleBodyType.SEDAN_4D] })).toBe(
      true,
    );
  });

  it('buildTemplateTree: gom hạng mục vào khối theo thứ tự, lọc kiểu xe, tách góc chụp', () => {
    const tree = buildTemplateTree(
      [
        row({
          code: 'S2',
          kind: CheckTemplateKind.SECTION,
          resultType: CheckResultType.YES_NO,
          sortOrder: 20,
        }),
        row({
          code: 'S1',
          kind: CheckTemplateKind.SECTION,
          resultType: CheckResultType.OK_NG,
          sortOrder: 10,
        }),
        row({ code: 'I2', parentId: 'S1', sortOrder: 2 }),
        row({ code: 'I1', parentId: 'S1', sortOrder: 1 }),
        row({
          code: 'VAN_ONLY',
          parentId: 'S1',
          sortOrder: 3,
          bodyTypes: [VehicleBodyType.MINIVAN],
        }),
        row({ code: 'ORPHAN', parentId: 'GONE' }),
        row({
          code: 'FRONT_LEFT',
          kind: CheckTemplateKind.PHOTO_ANGLE,
          isRequired: true,
        }),
      ],
      VehicleBodyType.SEDAN_4D,
    );

    expect(tree.sections.map((s) => s.code)).toEqual(['S1', 'S2']);
    expect(tree.sections[0].items.map((i) => i.code)).toEqual(['I1', 'I2']);
    expect(tree.sections[1].items).toEqual([]);
    expect(tree.photoAngles).toHaveLength(1);
    expect(tree.photoAngles[0]).toMatchObject({
      code: 'FRONT_LEFT',
      isRequired: true,
    });
  });
});
