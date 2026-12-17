import { BadRequestException } from '@nestjs/common';

import type { VehicleCheckTemplateTreeDto } from '@/v2/modules/vehicle-check-templates-garage/dto/vehicle-check-template.dto';
import {
  CheckResult,
  CheckResultType,
} from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { ReceptionStage } from '../entities/vehicle-reception.enums';
import {
  applyCheckResults,
  buildDeliveryChecks,
  buildReceptionChecks,
  findMissingPhotos,
} from './reception-checklist.builder';

const item = (code: string, extra: object = {}) =>
  ({
    id: `id-${code}`,
    code,
    name: `Tên ${code}`,
    defaultResult: null,
    requirePhotoWhenNg: false,
    ...extra,
  }) as never;

const tree = {
  sections: [
    {
      code: 'INTERIOR',
      name: 'Kiểm tra nội thất',
      resultType: CheckResultType.OK_NG,
      items: [
        item('AIR_CONDITIONER', { defaultResult: CheckResult.OK }),
        item('HAND_BRAKE'),
      ],
    },
    {
      code: 'BELONGINGS',
      name: 'Vật dụng',
      resultType: CheckResultType.YES_NO,
      items: [
        item('CHARGER', { requirePhotoWhenNg: true }),
        item('HAND_BRAKE'),
      ],
    },
  ],
  photoAngles: [],
} as unknown as VehicleCheckTemplateTreeDto;

describe('reception-checklist.builder', () => {
  it('buildReceptionChecks lưu lại tên, kiểu kết quả, giá trị chọn sẵn; bỏ mã trùng', () => {
    const seeds = buildReceptionChecks(tree);

    expect(seeds.map((s) => s.itemCode)).toEqual([
      'AIR_CONDITIONER',
      'HAND_BRAKE',
      'CHARGER',
    ]);
    expect(seeds[0]).toMatchObject({
      stage: ReceptionStage.RECEPTION,
      itemId: 'id-AIR_CONDITIONER',
      sectionCode: 'INTERIOR',
      sectionName: 'Kiểm tra nội thất',
      resultType: CheckResultType.OK_NG,
      itemName: 'Tên AIR_CONDITIONER',
      result: CheckResult.OK,
      sortOrder: 1,
    });
    expect(seeds[2]).toMatchObject({
      resultType: CheckResultType.YES_NO,
      requirePhotoWhenNg: true,
      sortOrder: 3,
    });
  });

  it('buildDeliveryChecks giữ bộ hạng mục lúc nhận, xóa kết quả và ghi chú', () => {
    const reception = buildReceptionChecks(tree).map((s) => ({
      ...s,
      note: 'ghi chú',
    }));
    const delivery = buildDeliveryChecks(reception);

    expect(delivery).toHaveLength(3);
    expect(delivery.every((d) => d.stage === ReceptionStage.DELIVERY)).toBe(
      true,
    );
    expect(delivery.every((d) => d.result === null && d.note === null)).toBe(
      true,
    );
    expect(delivery[0].itemName).toBe('Tên AIR_CONDITIONER');
  });

  describe('applyCheckResults', () => {
    const rows = () => buildReceptionChecks(tree);

    it('ghi kết quả và ghi chú, null xóa kết quả, chuỗi trống thành null', () => {
      const data = rows();
      const changed = applyCheckResults(data, [
        {
          itemCode: 'AIR_CONDITIONER',
          result: CheckResult.NG,
          note: '  Không lạnh ',
        },
        { itemCode: 'CHARGER', result: null, note: '' },
      ]);
      expect(changed).toHaveLength(2);
      expect(data[0]).toMatchObject({
        result: CheckResult.NG,
        note: 'Không lạnh',
      });
      expect(data[2]).toMatchObject({ result: null, note: null });
    });

    it('mã không thuộc phiếu hoặc kết quả sai kiểu khối thì 400', () => {
      expect(() =>
        applyCheckResults(rows(), [
          { itemCode: 'NOPE', result: CheckResult.OK },
        ]),
      ).toThrow(BadRequestException);
      expect(() =>
        applyCheckResults(rows(), [
          { itemCode: 'CHARGER', result: CheckResult.OK },
        ]),
      ).toThrow(BadRequestException);
    });
  });

  it('findMissingPhotos: báo góc bắt buộc chưa có ảnh và hạng mục NG cần ảnh', () => {
    const missing = findMissingPhotos(
      [
        { code: 'FRONT_LEFT', name: 'Góc trước trái' },
        { code: 'DASHBOARD', name: 'Đồng hồ' },
      ],
      [
        {
          id: 'c1',
          itemName: 'Lốp',
          result: CheckResult.NG,
          requirePhotoWhenNg: true,
        },
        {
          id: 'c2',
          itemName: 'Gương',
          result: CheckResult.NG,
          requirePhotoWhenNg: true,
        },
        {
          id: 'c3',
          itemName: 'Đèn',
          result: CheckResult.NG,
          requirePhotoWhenNg: false,
        },
        {
          id: 'c4',
          itemName: 'Kính',
          result: CheckResult.OK,
          requirePhotoWhenNg: true,
        },
      ],
      [
        { angle: 'DASHBOARD', checkId: null },
        { angle: 'DAMAGE_DETAIL', checkId: 'c2' },
      ],
    );

    expect(missing).toEqual({ angles: ['Góc trước trái'], items: ['Lốp'] });
  });

  it('findMissingPhotos: không có góc bắt buộc và không có NG thì không thiếu gì', () => {
    expect(findMissingPhotos([], [], [])).toEqual({ angles: [], items: [] });
  });
});
