import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not } from 'typeorm';

import {
  CreateGarageCustomerDto,
  UpdateGarageCustomerDto,
} from '../dto/garage-customer.dto';
import { GarageCustomer } from '../entities/garage-customer.entity';
import { ensurePartnerForGarageCustomer } from '../helpers/garage-customer-partner';
import {
  GarageCustomerType,
  ORGANIZATION_CUSTOMER_TYPES,
} from '../enums/garage-customer-type.enum';
import { toNameSearch } from '../helpers/garage-customer-phone';
import { nextGarageCustomerCode } from './garage-customer-resolver.service';

const OPTIONAL_KEYS = [
  'email',
  'address',
  'birthDate',
  'identityNumber',
  'taxCode',
  'notes',
] as const;

/** Field không thuộc loại khách: loại tổ chức bỏ CCCD và ngày sinh. MST dùng cho mọi loại, kể cả cá nhân. */
const fieldsClearedFor = (
  type: GarageCustomerType,
): ReadonlyArray<'identityNumber' | 'birthDate'> =>
  ORGANIZATION_CUSTOMER_TYPES.has(type) ? ['identityNumber', 'birthDate'] : [];

const UNIQUE_MESSAGES: Record<string, string> = {
  UQ_garage_customers_phone: 'Số điện thoại đã thuộc khách khác',
  UQ_garage_customers_tax_code: 'Mã số thuế đã thuộc khách khác',
  UQ_garage_customers_identity_number: 'CCCD đã thuộc khách khác',
};

/** Ghi khách garage từ màn hình quản lý. SĐT không bắt buộc; SĐT trùng khách khác (chưa xóa) thì 409. */
@Injectable()
export class GarageCustomerCommandService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  create(dto: CreateGarageCustomerDto, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const phone = dto.phone ?? null;
      if (phone) await assertPhoneFree(m, phone);
      const customerType = dto.customerType ?? GarageCustomerType.INDIVIDUAL;
      const optional = clearOtherTypeFields(pickOptional(dto), customerType);
      await assertDocumentsFree(m, optional);
      const code = await nextGarageCustomerCode(m);
      const saved = await saveOrConflict(
        m,
        m.create(GarageCustomer, {
          ...optional,
          customerType,
          code,
          name: dto.name,
          nameSearch: toNameSearch(dto.name),
          phone,
          createdBy: actorId ?? null,
          updatedBy: actorId ?? null,
          isDeleted: false,
        }),
      );
      return ensurePartnerForGarageCustomer(m, saved);
    });
  }

  update(id: string, dto: UpdateGarageCustomerDto, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const current = await lockCustomer(m, id);
      if (dto.phone !== undefined && dto.phone !== current.phone) {
        if (dto.phone) await assertPhoneFree(m, dto.phone, id);
        current.phone = dto.phone;
      }
      if (dto.name !== undefined) {
        current.name = dto.name;
        current.nameSearch = toNameSearch(dto.name);
      }
      if (dto.customerType !== undefined)
        current.customerType = dto.customerType;
      const optional = clearOtherTypeFields(
        pickOptional(dto),
        current.customerType,
      );
      await assertDocumentsFree(m, optional, id);
      Object.assign(current, optional, { updatedBy: actorId ?? null });
      // Khách cũ chưa nối danh mục gốc thì nối khi được sửa lần đầu.
      return ensurePartnerForGarageCustomer(
        m,
        await saveOrConflict(m, current),
      );
    });
  }

  /** Xóa mềm. Phiếu đã gắn vẫn giữ `customer_id` để tra lịch sử. */
  async softDelete(id: string, actorId?: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const current = await lockCustomer(m, id);
      current.isDeleted = true;
      current.updatedBy = actorId ?? null;
      await m.save(GarageCustomer, current);
    });
  }
}

function pickOptional(dto: Partial<CreateGarageCustomerDto>) {
  const out: Partial<GarageCustomer> = {};
  for (const key of OPTIONAL_KEYS) {
    const value = dto[key];
    if (value !== undefined) out[key] = value === '' ? null : value;
  }
  assertBirthDateNotFuture(out.birthDate);
  return out;
}

/** Bỏ field không thuộc loại khách: loại tổ chức không có CCCD và ngày sinh; cá nhân giữ đủ, gồm cả MST. */
export function clearOtherTypeFields(
  out: Partial<GarageCustomer>,
  customerType: GarageCustomerType,
): Partial<GarageCustomer> {
  for (const key of fieldsClearedFor(customerType)) out[key] = null;
  return out;
}

/** Ngày sinh không được sau hôm nay (so chuỗi `YYYY-MM-DD`, giờ Việt Nam). */
export function assertBirthDateNotFuture(
  birthDate: string | null | undefined,
  today = vnToday(),
): void {
  if (birthDate && birthDate > today) {
    throw new BadRequestException('Ngày sinh không được sau hôm nay');
  }
}

function vnToday(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

async function lockCustomer(m: EntityManager, id: string) {
  const found = await m.findOne(GarageCustomer, {
    where: { id, isDeleted: false },
    lock: { mode: 'pessimistic_write' },
  });
  if (!found) throw new NotFoundException('Không tìm thấy khách hàng');
  return found;
}

async function assertPhoneFree(
  m: EntityManager,
  phone: string,
  exceptId?: string,
) {
  const taken = await m.findOne(GarageCustomer, {
    where: {
      phone,
      isDeleted: false,
      ...(exceptId ? { id: Not(exceptId) } : {}),
    },
  });
  if (taken) {
    throw new ConflictException(
      `Số điện thoại đã thuộc khách ${taken.code} - ${taken.name}`,
    );
  }
}

/** CCCD và MST duy nhất trong các khách chưa xóa; trùng thì 409 kèm mã khách. */
async function assertDocumentsFree(
  m: EntityManager,
  values: Partial<GarageCustomer>,
  exceptId?: string,
) {
  const checks = [
    { key: 'identityNumber', label: 'CCCD' },
    { key: 'taxCode', label: 'Mã số thuế' },
  ] as const;
  for (const { key, label } of checks) {
    const value = values[key];
    if (!value) continue;
    const taken = await m.findOne(GarageCustomer, {
      where: {
        [key]: value,
        isDeleted: false,
        ...(exceptId ? { id: Not(exceptId) } : {}),
      },
    });
    if (taken) {
      throw new ConflictException(
        `${label} đã thuộc khách ${taken.code} - ${taken.name}`,
      );
    }
  }
}

/** Hai request cùng lúc vượt qua bước kiểm trùng: unique index chặn, đổi lỗi 23505 thành 409 theo constraint. */
async function saveOrConflict(m: EntityManager, entity: GarageCustomer) {
  try {
    return await m.save(GarageCustomer, entity);
  } catch (error) {
    const { code, constraint } = error as {
      code?: string;
      constraint?: string;
    };
    if (code === '23505') {
      throw new ConflictException(
        UNIQUE_MESSAGES[constraint ?? ''] ?? 'Dữ liệu đã thuộc khách khác',
      );
    }
    throw error;
  }
}
