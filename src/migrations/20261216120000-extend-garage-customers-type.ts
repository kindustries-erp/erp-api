import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPES = [
  'INDIVIDUAL',
  'COMPANY',
  'INSURER',
  'SUPPLIER',
  'INTERNAL',
  'OUTSOURCE',
];
const OLD_TYPES = ['INDIVIDUAL', 'COMPANY'];
const inList = (types: string[]) => types.map((t) => `'${t}'`).join(', ');

/**
 * `garage_customers.customer_type` thêm các nhóm đối tác của KGara: `INSURER` (bảo hiểm),
 * `SUPPLIER` (nhà cung cấp), `INTERNAL` (nội bộ), `OUTSOURCE` (gia công ngoài).
 * Chỉ nới CHECK, không đổi dữ liệu. `down` đưa loại mới về `COMPANY` rồi siết lại CHECK cũ.
 */
export class ExtendGarageCustomersType20261216120000 implements MigrationInterface {
  name = 'ExtendGarageCustomersType20261216120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garage_customers" DROP CONSTRAINT IF EXISTS "CHK_garage_customers_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_customers" ADD CONSTRAINT "CHK_garage_customers_type"
         CHECK ("customer_type" IN (${inList(TYPES)}))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "garage_customers" SET "customer_type" = 'COMPANY'
         WHERE "customer_type" NOT IN (${inList(OLD_TYPES)})`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_customers" DROP CONSTRAINT IF EXISTS "CHK_garage_customers_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_customers" ADD CONSTRAINT "CHK_garage_customers_type"
         CHECK ("customer_type" IN (${inList(OLD_TYPES)}))`,
    );
  }
}
