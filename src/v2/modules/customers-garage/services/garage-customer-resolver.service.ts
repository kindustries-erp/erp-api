import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { ensurePartnerForGarageCustomer } from '../helpers/garage-customer-partner';
import {
  normalizeVnPhone,
  toNameSearch,
} from '../helpers/garage-customer-phone';

export const GARAGE_CUSTOMER_CODE_PREFIX = 'KHG-';

/** Khách do resolver trả về luôn có SĐT (tìm theo SĐT, tạo mới hoặc vừa nhận SĐT). */
export type GarageCustomerWithPhone = GarageCustomer & { phone: string };

export interface ResolveGarageCustomerInput {
  phone: string | null | undefined;
  /** Tên trên phiếu: dùng khi phải tạo khách mới. */
  name: string;
  actorId?: string | null;
  /** Khách người dùng đã chọn trên form: phải khớp khách của SĐT. */
  expectedId?: string | null;
}

/** Mã kế tiếp `KHG-0001`; khóa advisory trong transaction để không trùng mã. */
export async function nextGarageCustomerCode(
  m: EntityManager,
): Promise<string> {
  await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    'garage_customers.code',
  ]);
  const rows = (await m.query(
    `SELECT COALESCE(MAX(substring("code" FROM $1)::int), 0) AS seq
       FROM "garage_customers" WHERE "code" ~ $2`,
    [
      `^${GARAGE_CUSTOMER_CODE_PREFIX}(\\d+)$`,
      `^${GARAGE_CUSTOMER_CODE_PREFIX}\\d+$`,
    ],
  )) as Array<{ seq: number | string }>;
  const next = Number(rows[0]?.seq ?? 0) + 1;
  return `${GARAGE_CUSTOMER_CODE_PREFIX}${String(next).padStart(4, '0')}`;
}

/**
 * Tìm khách garage theo SĐT, chưa có thì tạo. Gọi trong transaction của phiếu.
 * Khách đã chọn (`expectedId`) chưa có SĐT thì nhận SĐT của phiếu.
 * Hai request cùng SĐT: `ON CONFLICT DO NOTHING` trên unique index một phần, bên đến sau đọc lại khách đã có.
 */
@Injectable()
export class GarageCustomerResolverService {
  async resolve(
    m: EntityManager,
    input: ResolveGarageCustomerInput,
  ): Promise<GarageCustomerWithPhone> {
    const phone = normalizeVnPhone(input.phone);
    if (!phone) {
      throw new BadRequestException(
        'Số điện thoại khách không hợp lệ (cần 9 số sau +84)',
      );
    }
    const existing = await this.findByPhone(m, phone);
    if (input.expectedId && existing?.id !== input.expectedId) {
      const claimed = existing
        ? null
        : await this.claimPhone(m, input.expectedId, phone, input.actorId);
      if (claimed) return this.withPartner(m, claimed);
      throw new BadRequestException(
        'Số điện thoại không khớp khách hàng đã chọn',
      );
    }
    if (existing) return this.withPartner(m, existing);

    const name = input.name.trim();
    if (!name) throw new BadRequestException('Thiếu tên khách hàng');
    const code = await nextGarageCustomerCode(m);
    await m.query(
      `INSERT INTO "garage_customers" ("code", "name", "name_search", "phone", "created_by", "updated_by")
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT ("phone") WHERE "is_deleted" = false DO NOTHING`,
      [code, name, toNameSearch(name), phone, input.actorId ?? null],
    );
    const saved = await this.findByPhone(m, phone);
    if (!saved) throw new BadRequestException('Không tạo được khách hàng');
    return this.withPartner(m, saved);
  }

  /** Khách dùng trên phiếu, mới hay cũ, đều phải có ở danh mục đối tác gốc. */
  private withPartner(
    m: EntityManager,
    customer: GarageCustomerWithPhone,
  ): Promise<GarageCustomerWithPhone> {
    return ensurePartnerForGarageCustomer(
      m,
      customer,
    ) as Promise<GarageCustomerWithPhone>;
  }

  /**
   * Khách đã chọn chưa có SĐT (nhập từ file đối tác) và SĐT trên phiếu chưa thuộc ai: gán SĐT cho khách đó.
   * Khách đã có SĐT khác thì trả `null` (caller báo không khớp).
   */
  private async claimPhone(
    m: EntityManager,
    customerId: string,
    phone: string,
    actorId?: string | null,
  ): Promise<GarageCustomerWithPhone | null> {
    const updated = (await m.query(
      `UPDATE "garage_customers" SET "phone" = $2, "updated_by" = $3, "updated_at" = now()
        WHERE "id" = $1 AND "is_deleted" = false AND "phone" IS NULL
        RETURNING "id"`,
      [customerId, phone, actorId ?? null],
    )) as unknown[];
    if (!updated.length) return null;
    return m.findOne(GarageCustomer, {
      where: { id: customerId, isDeleted: false },
    }) as Promise<GarageCustomerWithPhone | null>;
  }

  findByPhone(
    m: EntityManager,
    phone: string,
  ): Promise<GarageCustomerWithPhone | null> {
    return m.findOne(GarageCustomer, {
      where: { phone, isDeleted: false },
    }) as Promise<GarageCustomerWithPhone | null>;
  }

  /**
   * Nối khách giữa phiếu dịch vụ `caseId` và các phiếu tiếp nhận gắn với nó:
   * phiếu nào chưa có khách thì nhận `customerId` (và điền SĐT, mã, tên nếu đang trống);
   * phiếu đã gắn khách khác thì 400. Gọi trong transaction của phiếu vừa lưu.
   */
  async linkCase(
    m: EntityManager,
    caseId: string,
    customer: Pick<GarageCustomer, 'id' | 'code' | 'name' | 'phone'>,
  ): Promise<void> {
    const conflicts = (await m.query(
      `SELECT 'case' AS kind FROM cases_garage
         WHERE id = $1 AND customer_id IS NOT NULL AND customer_id <> $2
       UNION ALL
       SELECT 'reception' FROM vehicle_receptions_garage
         WHERE case_id = $1 AND is_deleted = false
           AND customer_id IS NOT NULL AND customer_id <> $2
       LIMIT 1`,
      [caseId, customer.id],
    )) as unknown[];
    if (conflicts.length) {
      throw new BadRequestException(
        'Phiếu tiếp nhận và phiếu dịch vụ đang gắn hai khách khác nhau',
      );
    }
    const params = [
      caseId,
      customer.id,
      customer.phone,
      customer.code,
      customer.name,
    ];
    await m.query(
      `UPDATE cases_garage SET customer_id = $2,
              customer_phone = COALESCE(NULLIF(customer_phone, ''), $3),
              customer_code = COALESCE(NULLIF(customer_code, ''), $4),
              customer_name = COALESCE(NULLIF(customer_name, ''), $5)
        WHERE id = $1 AND customer_id IS NULL`,
      params,
    );
    await m.query(
      `UPDATE vehicle_receptions_garage SET customer_id = $2,
              customer_phone = COALESCE(NULLIF(customer_phone, ''), $3),
              customer_code = COALESCE(NULLIF(customer_code, ''), $4),
              customer_name = COALESCE(NULLIF(customer_name, ''), $5)
        WHERE case_id = $1 AND is_deleted = false AND customer_id IS NULL`,
      params,
    );
  }

  /** Khách theo id (chưa xóa); không có thì 400. */
  async findActive(m: EntityManager, id: string): Promise<GarageCustomer> {
    const found = await m.findOne(GarageCustomer, {
      where: { id, isDeleted: false },
    });
    if (!found) throw new BadRequestException('Khách hàng không tồn tại');
    return found;
  }
}
