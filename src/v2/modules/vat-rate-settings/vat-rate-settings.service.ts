import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type {
  CreateVatRateSettingDto,
  UpdateVatRateSettingDto,
  VatRateSettingResponse,
} from './dto/vat-rate-setting.dto';
import { VatRateSetting } from './entities/vat-rate-setting.entity';

const toResponse = (r: VatRateSetting): VatRateSettingResponse => ({
  id: r.id,
  rate: Number(r.rate),
  effectiveFrom: r.effectiveFrom,
  updatedAt: r.updatedAt,
});

/** Danh sách mức thuế suất VAT mặc định theo ngày hiệu lực. Luôn còn ít nhất một mức. */
@Injectable()
export class VatRateSettingsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(): Promise<VatRateSettingResponse[]> {
    const rows = await this.dataSource.manager.find(VatRateSetting, {
      where: { isDeleted: false },
      order: { effectiveFrom: 'DESC' },
    });
    return rows.map(toResponse);
  }

  create(dto: CreateVatRateSettingDto, actorId: string | null) {
    return this.write(async (m, rows) => {
      this.assertDayFree(rows, dto.effectiveFrom);
      return m.save(
        m.create(VatRateSetting, {
          rate: dto.rate.toFixed(2),
          effectiveFrom: dto.effectiveFrom,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
    });
  }

  update(id: string, dto: UpdateVatRateSettingDto, actorId: string | null) {
    return this.write(async (m, rows) => {
      const row = this.owned(rows, id);
      if (dto.effectiveFrom !== undefined) {
        this.assertDayFree(rows, dto.effectiveFrom, id);
        row.effectiveFrom = dto.effectiveFrom;
      }
      if (dto.rate !== undefined) row.rate = dto.rate.toFixed(2);
      row.updatedBy = actorId;
      return m.save(row);
    });
  }

  remove(id: string, actorId: string | null) {
    return this.write(async (m, rows) => {
      const row = this.owned(rows, id);
      if (rows.length === 1)
        throw new BadRequestException('Phải còn ít nhất một mức thuế suất.');
      row.isDeleted = true;
      row.updatedBy = actorId;
      return m.save(row);
    });
  }

  /** Khóa bảng khi ghi để hai người sửa cùng lúc không trùng ngày hoặc xóa hết mức. */
  private write(
    run: (m: EntityManager, rows: VatRateSetting[]) => Promise<VatRateSetting>,
  ): Promise<VatRateSettingResponse> {
    return this.dataSource.transaction(async (m) => {
      await m.query(
        'LOCK TABLE "vat_rate_settings" IN SHARE ROW EXCLUSIVE MODE',
      );
      const rows = await m.find(VatRateSetting, {
        where: { isDeleted: false },
      });
      return toResponse(await run(m, rows));
    });
  }

  private owned(rows: VatRateSetting[], id: string): VatRateSetting {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new NotFoundException('Mức thuế suất không tồn tại.');
    return row;
  }

  private assertDayFree(
    rows: VatRateSetting[],
    day: string,
    exceptId?: string,
  ) {
    if (rows.some((r) => r.effectiveFrom === day && r.id !== exceptId))
      throw new ConflictException('Ngày này đã có mức thuế suất.');
  }
}
