import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { GarageCustomer } from '../entities/garage-customer.entity';
import {
  normalizeVnPhone,
  toNameSearch,
} from '../helpers/garage-customer-phone';

export const GARAGE_CUSTOMER_CODE_PREFIX = 'KHG-';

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
 * Hai request cùng SĐT: `ON CONFLICT DO NOTHING` trên unique index một phần, bên đến sau đọc lại khách đã có.
 */
@Injectable()
export class GarageCustomerResolverService {
  async resolve(
    m: EntityManager,
    input: ResolveGarageCustomerInput,
  ): Promise<GarageCustomer> {
    const phone = normalizeVnPhone(input.phone);
    if (!phone) {
      throw new BadRequestException(
        'Số điện thoại khách không hợp lệ (cần 9 số sau +84)',
      );
    }
    const existing = await this.findByPhone(m, phone);
    if (input.expectedId && existing?.id !== input.expectedId) {
      throw new BadRequestException(
        'Số điện thoại không khớp khách hàng đã chọn',
      );
    }
    if (existing) return existing;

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
    return saved;
  }

  findByPhone(m: EntityManager, phone: string): Promise<GarageCustomer | null> {
    return m.findOne(GarageCustomer, { where: { phone, isDeleted: false } });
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
