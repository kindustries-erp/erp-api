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
import { toNameSearch } from '../helpers/garage-customer-phone';
import { nextGarageCustomerCode } from './garage-customer-resolver.service';

const OPTIONAL_KEYS = [
  'email',
  'address',
  'birthDate',
  'taxCode',
  'notes',
] as const;

/** Ghi khách garage từ màn hình quản lý. SĐT trùng khách khác (chưa xóa) thì 409. */
@Injectable()
export class GarageCustomerCommandService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  create(dto: CreateGarageCustomerDto, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      await assertPhoneFree(m, dto.phone);
      const code = await nextGarageCustomerCode(m);
      return saveOrConflict(
        m,
        m.create(GarageCustomer, {
          ...pickOptional(dto),
          code,
          name: dto.name,
          nameSearch: toNameSearch(dto.name),
          phone: dto.phone,
          createdBy: actorId ?? null,
          updatedBy: actorId ?? null,
          isDeleted: false,
        }),
      );
    });
  }

  update(id: string, dto: UpdateGarageCustomerDto, actorId?: string) {
    return this.dataSource.transaction(async (m) => {
      const current = await lockCustomer(m, id);
      if (dto.phone !== undefined && dto.phone !== current.phone) {
        await assertPhoneFree(m, dto.phone, id);
        current.phone = dto.phone;
      }
      if (dto.name !== undefined) {
        current.name = dto.name;
        current.nameSearch = toNameSearch(dto.name);
      }
      Object.assign(current, pickOptional(dto), { updatedBy: actorId ?? null });
      return saveOrConflict(m, current);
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

/** Hai request cùng lúc vượt qua `assertPhoneFree`: unique index chặn, đổi lỗi 23505 thành 409. */
async function saveOrConflict(m: EntityManager, entity: GarageCustomer) {
  try {
    return await m.save(GarageCustomer, entity);
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ConflictException('Số điện thoại đã thuộc khách khác');
    }
    throw error;
  }
}
