import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `garage_customers`: thêm `birth_date` (kiểu `date`, cho phép null để khách cũ không bị ảnh hưởng).
 * Địa chỉ giữ một ô text `address`, không tách phường/xã, tỉnh/thành.
 */
export class AddGarageCustomersAddressBirthDate20261205110000 implements MigrationInterface {
  name = 'AddGarageCustomersAddressBirthDate20261205110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garage_customers" ADD COLUMN IF NOT EXISTS "birth_date" date`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garage_customers" DROP COLUMN IF EXISTS "birth_date"`,
    );
  }
}
