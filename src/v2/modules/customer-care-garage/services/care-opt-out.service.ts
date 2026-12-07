import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';

import { normalizeVnPhone } from '@/v2/modules/garage-customers/helpers/garage-customer-phone';
import type {
  CreateCareOptOutDto,
  QueryCareOptOutsDto,
  RevokeCareOptOutDto,
} from '../dto/customer-care-query.dto';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareOptOutGarage } from '../entities/customer-care-opt-out-garage.entity';
import type { CareOptOutSource } from '../entities/customer-care.enums';

/**
 * Cờ không nhận tin ở cấp SĐT (D5, D15, plan 4.5). Nguồn: webhook `user_withdraw`, lỗi Zalo -139/-141, nhân viên.
 * Bật cờ thì hủy các tin `PENDING` của SĐT đó. Gỡ cờ bằng `revoked_at`, không xóa dòng.
 */
@Injectable()
export class CareOptOutService {
  constructor(
    @InjectRepository(CustomerCareOptOutGarage)
    private readonly repo: Repository<CustomerCareOptOutGarage>,
  ) {}

  async isOptedOut(phone: string, manager?: EntityManager): Promise<boolean> {
    const repo = manager
      ? manager.getRepository(CustomerCareOptOutGarage)
      : this.repo;
    return repo.exists({ where: { phone, revokedAt: IsNull() } });
  }

  async list(query: QueryCareOptOutsDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const qb = this.repo.createQueryBuilder('o');
    if (query.includeRevoked !== 'true') qb.andWhere('o.revokedAt IS NULL');
    if (query.source?.length) {
      qb.andWhere('o.source IN (:...sources)', { sources: query.source });
    }
    const search = query.search?.replace(/\D/g, '');
    if (search) {
      qb.andWhere('o.phone LIKE :phone', {
        phone: `%${search.replace(/^0/, '')}%`,
      });
    }
    const [items, total] = await qb
      .orderBy('o.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize };
  }

  /** Nhân viên bật cờ cho SĐT. */
  async createByStaff(dto: CreateCareOptOutDto, actorId?: string) {
    const phone = normalizeVnPhone(dto.phone);
    if (!phone) throw new BadRequestException('SĐT không hợp lệ.');
    if (await this.isOptedOut(phone)) {
      throw new ConflictException('SĐT này đã có cờ không nhận tin.');
    }
    return this.repo.manager.transaction((m) =>
      this.flagPhone(m, {
        phone,
        source: 'STAFF',
        customerId: dto.customerId ?? null,
        reason: dto.reason ?? null,
        createdBy: actorId ?? null,
      }),
    );
  }

  /**
   * Bật cờ cho SĐT (idempotent) và hủy tin đang chờ của SĐT. Đã có cờ hiệu lực thì trả cờ đó.
   * Dùng trong transaction của luồng gọi.
   */
  async flagPhone(
    m: EntityManager,
    input: {
      phone: string;
      source: CareOptOutSource;
      customerId?: string | null;
      zaloUserId?: string | null;
      reason?: string | null;
      createdBy?: string | null;
    },
  ): Promise<CustomerCareOptOutGarage> {
    const repo = m.getRepository(CustomerCareOptOutGarage);
    const existing = await repo.findOne({
      where: { phone: input.phone, revokedAt: IsNull() },
    });
    const saved =
      existing ??
      (await repo.save(
        repo.create({
          phone: input.phone,
          zaloUserId: input.zaloUserId ?? null,
          customerId: input.customerId ?? null,
          source: input.source,
          reason: input.reason ?? null,
          createdBy: input.createdBy ?? null,
        }),
      ));
    await this.cancelPendingForPhone(m, input.phone);
    return saved;
  }

  /** Cờ theo Zalo user_id khi `user_withdraw` chưa tra được SĐT (idempotent). */
  async flagZaloUser(
    m: EntityManager,
    zaloUserId: string,
  ): Promise<CustomerCareOptOutGarage> {
    const repo = m.getRepository(CustomerCareOptOutGarage);
    const existing = await repo.findOne({
      where: { zaloUserId, revokedAt: IsNull() },
    });
    return (
      existing ??
      repo.save(
        repo.create({
          zaloUserId,
          source: 'ZALO_WITHDRAW',
          reason: 'Khách rút đồng ý trên Zalo (chưa có SĐT)',
        }),
      )
    );
  }

  async revoke(id: string, dto: RevokeCareOptOutDto, actorId?: string) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy cờ không nhận tin.');
    if (row.revokedAt) {
      throw new BadRequestException('Cờ này đã được gỡ.');
    }
    const reason = dto.reason?.trim();
    if (row.source === 'ZALO_WITHDRAW' && !reason) {
      throw new BadRequestException(
        'Khách đã rút đồng ý trên Zalo: phải ghi lý do khi gỡ cờ.',
      );
    }
    row.revokedAt = new Date();
    row.revokedBy = actorId ?? null;
    if (reason)
      row.reason = [row.reason, `Gỡ: ${reason}`].filter(Boolean).join(' | ');
    return this.repo.save(row);
  }

  private async cancelPendingForPhone(m: EntityManager, phone: string) {
    await m
      .createQueryBuilder()
      .update(CustomerCareMessageGarage)
      .set({
        status: 'SKIPPED_OPT_OUT',
        skipReason: 'Khách có cờ không nhận tin',
      })
      .where('phone = :phone AND status = :status', {
        phone,
        status: 'PENDING',
      })
      .execute();
  }
}
