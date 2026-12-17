import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { applyBranchScope } from '@/v2/core/branches-core';
import type { CasePlateSuggestion } from '../dto/case-plate-suggest.dto';
import { CaseGarage } from '../entities/case-garage.entity';

/** Số ký tự (sau chuẩn hóa) tối thiểu để gợi ý. */
export const PLATE_SUGGEST_MIN_CHARS = 2;
/** Lấy dư dòng để còn đủ biển khác nhau sau khi gộp phiếu cùng biển. */
const OVERFETCH = 10;
/** Biển số chuẩn hóa ở SQL: viết hoa, chỉ giữ chữ và số. */
const PLATE_SQL = `regexp_replace(upper(coalesce("c"."license_plate", '')), '[^A-Z0-9]', '', 'g')`;

/** `51l-906.83` → `51L90683`. */
export const normalizePlate = (value: string | null | undefined) =>
  (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

interface PlateRow {
  id: string;
  case_code: string | null;
  license_plate: string;
  customer_name: string | null;
  customer_phone: string | null;
  customer_code: string | null;
  vehicle_brand_name: string | null;
  vehicle_model_name: string | null;
  issued_at: Date | null;
}

/**
 * Gợi ý biển số đã từng làm khi gõ ở phiếu dịch vụ: so khớp bỏ dấu, khoảng trắng, hoa thường;
 * mỗi biển trả phiếu gần nhất (theo ngày phát sinh) để điền lại khách và xe.
 */
@Injectable()
export class CasePlateSuggestService {
  constructor(
    @InjectRepository(CaseGarage)
    private readonly cases: Repository<CaseGarage>,
  ) {}

  async suggest(
    branchId: string | undefined,
    q: string,
    limit = 8,
  ): Promise<CasePlateSuggestion[]> {
    const plate = normalizePlate(q);
    if (plate.length < PLATE_SUGGEST_MIN_CHARS) return [];

    const qb = this.cases
      .createQueryBuilder('c')
      .select([
        '"c"."id" AS id',
        '"c"."case_code" AS case_code',
        '"c"."license_plate" AS license_plate',
        '"c"."customer_name" AS customer_name',
        '"c"."customer_phone" AS customer_phone',
        '"c"."customer_code" AS customer_code',
        '"c"."vehicle_brand_name" AS vehicle_brand_name',
        '"c"."vehicle_model_name" AS vehicle_model_name',
        '"c"."issued_at" AS issued_at',
      ])
      .where('"c"."is_deleted" = false')
      .andWhere('"c"."external_deleted_at" IS NULL')
      .andWhere(`${PLATE_SQL} LIKE :plate`, { plate: `%${plate}%` });
    applyBranchScope(qb, 'c', branchId);
    const rows = await qb
      .orderBy('"c"."issued_at"', 'DESC', 'NULLS LAST')
      .addOrderBy('"c"."id"', 'DESC')
      .limit(limit * OVERFETCH)
      .getRawMany<PlateRow>();

    return latestPerPlate(rows, limit);
  }
}

/** Giữ dòng đầu (mới nhất) của mỗi biển chuẩn hóa, tối đa `limit` biển. */
export function latestPerPlate(
  rows: readonly PlateRow[],
  limit: number,
): CasePlateSuggestion[] {
  const seen = new Set<string>();
  const out: CasePlateSuggestion[] = [];
  for (const r of rows) {
    const key = normalizePlate(r.license_plate);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      caseId: r.id,
      caseCode: r.case_code,
      licensePlate: r.license_plate.trim(),
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      customerCode: r.customer_code,
      vehicleBrandName: r.vehicle_brand_name,
      vehicleModelName: r.vehicle_model_name,
      issuedAt: r.issued_at,
    });
    if (out.length >= limit) break;
  }
  return out;
}
