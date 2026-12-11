import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Seed cấu hình mặc định của phiếu tiếp nhận xe theo mẫu Excel "Phiếu tiếp nhận và bàn giao xe":
 * 8 khối kiểm tra kèm hạng mục và 14 góc chụp ảnh (không góc nào bắt buộc). Mọi dòng `is_system = true`.
 * Chạy lại không nhân đôi: bỏ qua dòng đã có cùng `kind`, khối cha và `code` (chưa xóa mềm).
 * Dữ liệu nằm ngay trong migration để không phụ thuộc code ứng dụng về sau.
 */
export class SeedVehicleCheckTemplatesGarage20261203160100 implements MigrationInterface {
  name = 'SeedVehicleCheckTemplatesGarage20261203160100';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [index, section] of SECTIONS.entries()) {
      await queryRunner.query(INSERT_ROOT_SQL, [
        'SECTION',
        section.code,
        section.name,
        section.resultType,
        section.allowOtherNote,
        false,
        (index + 1) * 10,
      ]);
      for (const [itemIndex, [code, name, icon]] of section.items.entries()) {
        await queryRunner.query(INSERT_ITEM_SQL, [
          section.code,
          code,
          name,
          icon ?? null,
          itemIndex + 1,
        ]);
      }
    }

    for (const [index, [code, name]] of PHOTO_ANGLES.entries()) {
      await queryRunner.query(INSERT_ROOT_SQL, [
        'PHOTO_ANGLE',
        code,
        name,
        null,
        false,
        false,
        index + 1,
      ]);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "vehicle_check_templates_garage" WHERE "is_system" = true AND "kind" = 'ITEM'`,
    );
    await queryRunner.query(
      `DELETE FROM "vehicle_check_templates_garage" WHERE "is_system" = true AND "kind" IN ('SECTION', 'PHOTO_ANGLE')`,
    );
  }
}

/** $1 kind, $2 code, $3 name, $4 result_type, $5 allow_other_note, $6 is_required, $7 sort_order. */
const INSERT_ROOT_SQL = `
  INSERT INTO "vehicle_check_templates_garage"
    ("kind", "code", "name", "result_type", "allow_other_note", "is_required", "sort_order", "is_system")
  SELECT CAST($1 AS varchar), CAST($2 AS varchar), CAST($3 AS varchar), CAST($4 AS varchar),
         CAST($5 AS boolean), CAST($6 AS boolean), CAST($7 AS smallint), true
  WHERE NOT EXISTS (
    SELECT 1 FROM "vehicle_check_templates_garage" t
    WHERE t."kind" = CAST($1 AS varchar) AND t."parent_id" IS NULL
      AND t."code" = CAST($2 AS varchar) AND t."is_deleted" = false
  )`;

/** $1 mã khối cha, $2 code, $3 name, $4 icon, $5 sort_order. */
const INSERT_ITEM_SQL = `
  INSERT INTO "vehicle_check_templates_garage"
    ("kind", "parent_id", "code", "name", "icon", "sort_order", "is_system")
  SELECT 'ITEM', s."id", CAST($2 AS varchar), CAST($3 AS varchar), CAST($4 AS varchar),
         CAST($5 AS smallint), true
  FROM "vehicle_check_templates_garage" s
  WHERE s."kind" = 'SECTION' AND s."code" = CAST($1 AS varchar) AND s."is_deleted" = false
    AND NOT EXISTS (
      SELECT 1 FROM "vehicle_check_templates_garage" t
      WHERE t."kind" = 'ITEM' AND t."parent_id" = s."id"
        AND t."code" = CAST($2 AS varchar) AND t."is_deleted" = false
    )`;

interface SeedSection {
  code: string;
  name: string;
  resultType: 'OK_NG' | 'YES_NO' | 'CHECK';
  allowOtherNote: boolean;
  /** `[code, name, icon?]` */
  items: ReadonlyArray<readonly [string, string, string?]>;
}

export const SECTIONS: readonly SeedSection[] = [
  {
    code: 'INTERIOR',
    name: 'Kiểm tra nội thất',
    resultType: 'OK_NG',
    allowOtherNote: true,
    items: [
      ['AIR_CONDITIONER', 'Máy lạnh'],
      ['HAND_BRAKE', 'Phanh tay'],
      ['BRAKE_CLUTCH_PEDAL', 'Bàn đạp phanh/ Ly hợp'],
      ['SEATS_HEADLINER', 'Ghế, la phông'],
    ],
  },
  {
    code: 'WARNING_LIGHTS',
    name: 'Đèn cảnh báo/ chỉ báo bất thường',
    resultType: 'CHECK',
    allowOtherNote: true,
    items: [
      ['ENGINE_CHECK', 'Đèn check engine', 'ENGINE'],
      ['OIL_PRESSURE', 'Áp suất dầu', 'OIL'],
      ['COOLANT_TEMP', 'Nhiệt độ nước làm mát', 'COOLANT'],
      ['BATTERY_CHARGE', 'Ắc quy/ sạc', 'BATTERY'],
      ['BRAKE_SYSTEM', 'Hệ thống phanh', 'BRAKE'],
      ['ABS', 'ABS', 'ABS'],
      ['AIRBAG', 'Túi khí', 'AIRBAG'],
      ['TIRE_PRESSURE', 'Áp suất lốp', 'TPMS'],
      ['STABILITY_CONTROL', 'Cân bằng điện tử', 'ESP'],
      ['POWER_STEERING', 'Trợ lực lái', 'EPS'],
      ['STOP', 'STOP', 'STOP'],
      ['REDUCE_POWER', 'REDUCE (giảm công suất)', 'REDUCE'],
    ],
  },
  {
    code: 'BELONGINGS',
    name: 'Kiểm tra vật dụng trong xe',
    resultType: 'YES_NO',
    allowOtherNote: true,
    items: [
      ['CHARGER', 'Thiết bị sạc'],
      ['MEMORY_USB', 'Thẻ nhớ, USB'],
      ['GLASSES_PERFUME', 'Mắt kính, nước hoa'],
    ],
  },
  {
    code: 'EXTERIOR_LEFT_FRONT',
    name: 'Kiểm tra phần bên trái, phía trước xe',
    resultType: 'OK_NG',
    allowOtherNote: false,
    items: [
      ['MIRROR_FRONT_LEFT', 'Kính chiếu hậu trước trái'],
      ['WHEEL_FRONT_LEFT', 'Bánh xe trước trái (lốp, mâm xe, vòi xe)'],
      ['WHEEL_REAR_LEFT', 'Bánh xe sau trái (lốp, mâm xe, vòi xe)'],
      ['LOGO_DECAL', 'Logo, tem, nhãn'],
      ['WINDSHIELD_FRONT', 'Kính chắn gió trước'],
      ['WIPER_FRONT', 'Gạt mưa trước'],
      ['HEADLIGHT_LEFT', 'Đèn pha trước trái'],
      ['FOG_LIGHT_LEFT', 'Đèn sương mù trái'],
      ['HEADLIGHT_RIGHT', 'Đèn pha trước phải'],
      ['FOG_LIGHT_RIGHT', 'Đèn sương mù phải'],
    ],
  },
  {
    code: 'EXTERIOR_RIGHT_REAR',
    name: 'Kiểm tra phần bên phải, phía sau xe',
    resultType: 'OK_NG',
    allowOtherNote: false,
    items: [
      ['MIRROR_FRONT_RIGHT', 'Kính chiếu hậu trước phải'],
      ['WHEEL_FRONT_RIGHT', 'Bánh xe trước phải (lốp, mâm xe, vòi xe)'],
      ['WHEEL_REAR_RIGHT', 'Bánh xe sau phải (lốp, mâm xe, vòi xe)'],
      ['FUEL_CAP', 'Nắp bình xăng'],
      ['WINDSHIELD_REAR', 'Kính chắn gió sau'],
      ['WIPER_REAR', 'Gạt mưa sau'],
      ['TURN_SIGNAL_REAR_RIGHT', 'Đèn báo rẽ sau phải'],
      ['TAIL_LIGHT_RIGHT', 'Đèn lái sau phải'],
      ['TAIL_LIGHT_LEFT', 'Đèn lái sau trái'],
      ['TURN_SIGNAL_REAR_LEFT', 'Đèn báo rẽ sau trái'],
      ['SPARE_TIRE_TOOLS', 'Lốp dự phòng, bộ dụng cụ đồ nghề'],
    ],
  },
  {
    code: 'ENGINE_BAY',
    name: 'Kiểm tra khoang động cơ',
    resultType: 'OK_NG',
    allowOtherNote: false,
    items: [
      ['BATTERY', 'Bình điện'],
      ['ENGINE_OIL', 'Dầu động cơ'],
      ['COOLANT', 'Nước làm mát động cơ'],
      ['WASHER_FLUID', 'Nước rửa kính'],
      ['BRAKE_CLUTCH_FLUID', 'Dầu phanh/ly hợp'],
      ['POWER_STEERING_FLUID', 'Dầu trợ lực lái'],
      ['HOSES', 'Tình trạng các đường ống'],
      ['DRIVE_BELT', 'Dây đai dẫn động'],
    ],
  },
  {
    code: 'PRIORITY',
    name: 'Mức độ ưu tiên',
    resultType: 'YES_NO',
    allowOtherNote: false,
    items: [
      ['IS_REPEAT_REPAIR', 'Xe sửa chữa lại'],
      ['HAS_APPOINTMENT', 'Xe có đặt hẹn'],
      ['IS_WARRANTY', 'Xe bảo hành'],
    ],
  },
  {
    code: 'OTHER_INFO',
    name: 'Thông tin khác',
    resultType: 'YES_NO',
    allowOtherNote: false,
    items: [
      [
        'KEEP_OLD_PARTS_FOR_CLAIM',
        'Đại lý giữ phụ tùng cũ trả bảo hành/bảo hiểm',
      ],
      ['RETURN_OLD_PARTS', 'Trả phụ tùng cũ cho khách hàng'],
      ['CAR_WASH', 'Rửa xe'],
      ['CUSTOMER_WAITING', 'Khách hàng chờ tại xưởng'],
    ],
  },
];

/** `[code, name]` theo thứ tự hiển thị. */
export const PHOTO_ANGLES: ReadonlyArray<readonly [string, string]> = [
  ['FRONT_LEFT', 'Góc trước trái'],
  ['FRONT_RIGHT', 'Góc trước phải'],
  ['REAR_LEFT', 'Góc sau trái'],
  ['REAR_RIGHT', 'Góc sau phải'],
  ['FRONT', 'Đầu xe'],
  ['REAR', 'Đuôi xe'],
  ['LEFT', 'Hông trái'],
  ['RIGHT', 'Hông phải'],
  ['TOP', 'Nóc xe'],
  ['DASHBOARD', 'Đồng hồ (km, xăng, đèn báo)'],
  ['INTERIOR', 'Nội thất'],
  ['ENGINE_BAY', 'Khoang động cơ'],
  ['TRUNK', 'Cốp xe'],
  ['DAMAGE_DETAIL', 'Chi tiết hư hỏng'],
];
