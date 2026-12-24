import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  escapeSqlLike,
  normalizeSearchKeyword,
  normalizeSqlTextExpr,
} from '@/common/utils/query-builder.util';
import { applyBranchScope } from '@/v2/core/platform/branches';
import type {
  CasePlateCompletionNote,
  CasePlateSuggestion,
} from '../dto/case-plate-suggest.dto';
import { CaseGarage } from '../entities/case-garage.entity';

/** Số ký tự (sau chuẩn hóa) tối thiểu để gợi ý. */
export const PLATE_SUGGEST_MIN_CHARS = 2;
/** Lấy dư dòng để còn đủ gợi ý khác nhau sau khi gộp phiếu trùng. */
const OVERFETCH = 10;
/** Biển số chuẩn hóa ở SQL: viết hoa, chỉ giữ chữ và số. */
const PLATE_SQL = `regexp_replace(upper(coalesce("c"."license_plate", '')), '[^A-Z0-9]', '', 'g')`;

const NAME_SQL = normalizeSqlTextExpr(`coalesce("c"."customer_name", '')`);

/** `51l-906.83` → `51L90683`. */
export const normalizePlate = (value: string | null | undefined) =>
  (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

interface PlateRow {
  id: string;
  case_code: string | null;
  license_plate: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_code: string | null;
  vehicle_brand_name: string | null;
  vehicle_model_name: string | null;
  issued_at: Date | null;
}

/**
 * Gợi ý từ phiếu đã làm khi gõ biển số hoặc tên khách ở phiếu dịch vụ: so khớp bỏ dấu, hoa thường, phiếu mới
 * nhất (theo ngày phát sinh) lên trước để điền lại khách và xe.
 */
@Injectable()
export class CasePlateSuggestService {
  constructor(
    @InjectRepository(CaseGarage)
    private readonly cases: Repository<CaseGarage>,
  ) {}

  /** Theo biển số: mỗi biển một phiếu gần nhất. */
  async suggest(
    branchId: string | undefined,
    q: string,
    limit = 8,
  ): Promise<CasePlateSuggestion[]> {
    const plate = normalizePlate(q);
    if (plate.length < PLATE_SUGGEST_MIN_CHARS) return [];
    const rows = await this.latestRows(
      branchId,
      `${PLATE_SQL} LIKE :plate`,
      { plate: `%${plate}%` },
      limit,
    );
    return this.withNotes(
      branchId,
      latestPerKey(rows, (r) => normalizePlate(r.license_plate), limit),
    );
  }

  /** Theo tên khách: mỗi cặp khách và xe một phiếu gần nhất (khách nhiều xe có nhiều gợi ý). */
  async suggestByCustomer(
    branchId: string | undefined,
    q: string,
    limit = 8,
  ): Promise<CasePlateSuggestion[]> {
    const name = normalizeSearchKeyword(q);
    if (name.length < PLATE_SUGGEST_MIN_CHARS) return [];
    const rows = await this.latestRows(
      branchId,
      `${NAME_SQL} LIKE :name`,
      { name: `%${escapeSqlLike(name)}%` },
      limit,
    );
    return this.withNotes(branchId, latestPerKey(rows, customerCarKey, limit));
  }

  /** Phiếu còn hiệu lực khớp điều kiện, mới nhất trước. */
  private latestRows(
    branchId: string | undefined,
    match: string,
    params: Record<string, string>,
    limit: number,
  ): Promise<PlateRow[]> {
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
      .andWhere(match, params);
    applyBranchScope(qb, 'c', branchId);
    return qb
      .orderBy('"c"."issued_at"', 'DESC', 'NULLS LAST')
      .addOrderBy('"c"."id"', 'DESC')
      .limit(limit * OVERFETCH)
      .getRawMany<PlateRow>();
  }

  private async withNotes(
    branchId: string | undefined,
    suggestions: BareSuggestion[],
  ): Promise<CasePlateSuggestion[]> {
    const plates = suggestions
      .map((s) => normalizePlate(s.licensePlate))
      .filter(Boolean);
    const notes = await this.latestNotes(branchId, [...new Set(plates)]);
    return suggestions.map((s) => ({
      ...s,
      lastCompletionNote: notes.get(normalizePlate(s.licensePlate)) ?? null,
    }));
  }

  /** Ghi chú sửa chữa gần nhất có nội dung của từng biển (chuẩn hóa), theo ngày phát sinh. */
  private async latestNotes(
    branchId: string | undefined,
    plates: readonly string[],
  ): Promise<Map<string, CasePlateCompletionNote>> {
    if (plates.length === 0) return new Map();
    const qb = this.cases
      .createQueryBuilder('c')
      .select([
        `${PLATE_SQL} AS plate`,
        '"c"."id" AS id',
        '"c"."case_code" AS case_code',
        '"c"."completion_note" AS completion_note',
        '"c"."completed_at" AS completed_at',
      ])
      .distinctOn([PLATE_SQL])
      .where('"c"."is_deleted" = false')
      .andWhere('"c"."external_deleted_at" IS NULL')
      .andWhere(`btrim(coalesce("c"."completion_note", '')) <> ''`)
      .andWhere(`${PLATE_SQL} IN (:...plates)`, { plates });
    applyBranchScope(qb, 'c', branchId);
    const rows = await qb
      .orderBy(PLATE_SQL)
      .addOrderBy('"c"."issued_at"', 'DESC', 'NULLS LAST')
      .addOrderBy('"c"."id"', 'DESC')
      .getRawMany<NoteRow>();
    return new Map(
      rows.map((r) => [
        r.plate,
        {
          note: r.completion_note.trim(),
          caseId: r.id,
          caseCode: r.case_code,
          completedAt: r.completed_at,
        },
      ]),
    );
  }
}

interface NoteRow {
  plate: string;
  id: string;
  case_code: string | null;
  completion_note: string;
  completed_at: Date | null;
}

type BareSuggestion = Omit<CasePlateSuggestion, 'lastCompletionNote'>;

/** Tên khách và biển số; phiếu không có biển thì phân biệt bằng SĐT. */
const customerCarKey = (r: PlateRow) =>
  [
    normalizeSearchKeyword(r.customer_name ?? ''),
    normalizePlate(r.license_plate) || (r.customer_phone ?? ''),
  ].join('|');

/** Giữ dòng đầu (mới nhất) của mỗi khóa, tối đa `limit` dòng; khóa rỗng thì bỏ. */
export function latestPerKey(
  rows: readonly PlateRow[],
  keyOf: (row: PlateRow) => string,
  limit: number,
): BareSuggestion[] {
  const seen = new Set<string>();
  const out: BareSuggestion[] = [];
  for (const r of rows) {
    const key = keyOf(r);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      caseId: r.id,
      caseCode: r.case_code,
      licensePlate: (r.license_plate ?? '').trim(),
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
