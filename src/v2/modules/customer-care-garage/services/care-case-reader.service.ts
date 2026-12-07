import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import {
  CARE_COUNTED_STATUSES,
  CARE_UNCOUNTED_CAMPAIGNS,
  type CareMessageCampaign,
} from '../entities/customer-care.enums';
import {
  CARE_CASE_NOT_EXCLUDED_SQL,
  CARE_OPEN_CASE_STATUSES,
} from '../helpers/care-candidate.rules';
import { CARE_FREQUENCY_WINDOW_DAYS } from '../helpers/care-frequency.rules';

/** Phiếu dịch vụ kèm khách garage và mốc giao xe, dùng khi xếp tin và khi kiểm lại lúc gửi. */
export interface CareCaseRow {
  caseId: string;
  caseCode: string | null;
  licensePlate: string | null;
  vehicleBrandName: string | null;
  vehicleModelName: string | null;
  status: string;
  isDeleted: boolean;
  externalDeletedAt: Date | null;
  classification: string | null;
  accountKey: string | null;
  excludeFromReports: boolean | null;
  caseDeliveredAt: Date | null;
  caseCompletedAt: Date | null;
  receptionDeliveredAt: Date | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  hasOpenCase: boolean;
}

const OPEN_STATUSES_SQL = CARE_OPEN_CASE_STATUSES.map((s) => `'${s}'`).join(
  ', ',
);

/** Cột chung; `c` = `cases_garage`, `gc` = `garage_customers`, `r` = phiếu tiếp nhận đã giao gần nhất. */
const CASE_SELECT = `
  SELECT
    c.id AS "caseId", c.case_code AS "caseCode", c.license_plate AS "licensePlate",
    c.vehicle_brand_name AS "vehicleBrandName", c.vehicle_model_name AS "vehicleModelName",
    c.status AS "status", c.is_deleted AS "isDeleted", c.external_deleted_at AS "externalDeletedAt",
    c.classification AS "classification", c.account_key AS "accountKey",
    c.exclude_from_reports AS "excludeFromReports",
    c.delivered_at AS "caseDeliveredAt", c.completed_at AS "caseCompletedAt",
    r.delivered_at AS "receptionDeliveredAt",
    gc.id AS "customerId", gc.name AS "customerName", gc.phone AS "customerPhone",
    CASE WHEN gc.id IS NULL THEN false ELSE EXISTS (
      SELECT 1 FROM cases_garage o
      WHERE o.customer_id = gc.id AND o.id <> c.id AND o.is_deleted = false
        AND o.external_deleted_at IS NULL AND o.status IN (${OPEN_STATUSES_SQL})
    ) END AS "hasOpenCase"
  FROM cases_garage c
  LEFT JOIN garage_customers gc ON gc.id = c.customer_id AND gc.is_deleted = false
  LEFT JOIN LATERAL (
    SELECT MAX(vr.delivered_at) AS delivered_at FROM vehicle_receptions_garage vr
    WHERE vr.case_id = c.id AND vr.status = 'DELIVERED' AND vr.is_deleted = false
  ) r ON true`;

const COUNTED_SQL = CARE_COUNTED_STATUSES.map((s) => `'${s}'`).join(', ');
const UNCOUNTED_SQL = CARE_UNCOUNTED_CAMPAIGNS.map((s) => `'${s}'`).join(', ');

@Injectable()
export class CareCaseReaderService {
  /**
   * Phiếu `COMPLETED`, chưa xóa, không thuộc nhóm loại trừ, có mốc giao xe trong `[from, to)`
   * và chưa có tin cảm ơn (plan 4.1).
   */
  findThanksCandidates(
    m: EntityManager,
    range: { from: Date; to: Date },
  ): Promise<CareCaseRow[]> {
    return m.query(
      `${CASE_SELECT}
      WHERE c.status = 'COMPLETED' AND c.is_deleted = false AND c.external_deleted_at IS NULL
        AND ${CARE_CASE_NOT_EXCLUDED_SQL}
        AND COALESCE(r.delivered_at, c.delivered_at, c.completed_at) >= $1
        AND COALESCE(r.delivered_at, c.delivered_at, c.completed_at) < $2
        AND NOT EXISTS (
          SELECT 1 FROM customer_care_messages_garage m
          WHERE m.dedupe_key = 'THANKS:' || c.id::text
        )
      ORDER BY COALESCE(r.delivered_at, c.delivered_at, c.completed_at)`,
      [range.from, range.to],
    );
  }

  async findCase(
    m: EntityManager,
    caseId: string,
  ): Promise<CareCaseRow | null> {
    const rows: CareCaseRow[] = await m.query(
      `${CASE_SELECT} WHERE c.id = $1`,
      [caseId],
    );
    return rows[0] ?? null;
  }

  /**
   * Đếm cho chống gửi quá nhiều (D14): tin đã tính của SĐT trong 30 ngày (trừ `TEST` và tin giao dịch),
   * và tin cùng chiến dịch (kể cả đang chờ) trong `dedupeDays` ngày. Bỏ qua tin `excludeId`.
   */
  async countForFrequency(
    m: EntityManager,
    input: {
      phone: string;
      campaign: CareMessageCampaign;
      dedupeDays: number;
      now: Date;
      excludeId?: string | null;
    },
  ): Promise<{
    sentLast30d: number;
    sameCampaignWithinDedupe: number;
    lastSameCampaignId: string | null;
  }> {
    const rows: {
      sent: string;
      same: string;
      last_id: string | null;
    }[] = await m.query(
      `SELECT
         COUNT(*) FILTER (
           WHERE campaign NOT IN (${UNCOUNTED_SQL}) AND status IN (${COUNTED_SQL})
             AND COALESCE(sent_at, updated_at) >= $2::timestamptz - make_interval(days => $3)
         ) AS sent,
         COUNT(*) FILTER (
           WHERE campaign = $4 AND status IN (${COUNTED_SQL}, 'PENDING')
             AND COALESCE(sent_at, scheduled_at) >= $2::timestamptz - make_interval(days => $5)
         ) AS same,
         (ARRAY_AGG(id ORDER BY COALESCE(sent_at, scheduled_at) DESC) FILTER (
           WHERE campaign = $4 AND status IN (${COUNTED_SQL}, 'PENDING')
         ))[1] AS last_id
       FROM customer_care_messages_garage
       WHERE phone = $1 AND ($6::uuid IS NULL OR id <> $6::uuid)`,
      [
        input.phone,
        input.now,
        CARE_FREQUENCY_WINDOW_DAYS,
        input.campaign,
        input.dedupeDays,
        input.excludeId ?? null,
      ],
    );
    const row = rows[0];
    return {
      sentLast30d: Number(row?.sent ?? 0),
      sameCampaignWithinDedupe: Number(row?.same ?? 0),
      lastSameCampaignId: row?.last_id ?? null,
    };
  }
}
