import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import type {
  QueryCareFeedbacksDto,
  QueryCareMessagesDto,
} from '../dto/customer-care-query.dto';

/** Hạn xử lý đánh giá thấp (Q2). */
export const CARE_FEEDBACK_DEADLINE_HOURS = 24;

export interface CareMessageListRow {
  id: string;
  campaign: string;
  status: string;
  skipReason: string | null;
  phone: string | null;
  caseId: string | null;
  caseCode: string | null;
  /** Phiếu tiếp nhận của tin xác nhận nhận xe. */
  receptionId: string | null;
  receptionNo: string | null;
  licensePlate: string | null;
  customerId: string | null;
  customerName: string | null;
  anchorAt: Date | null;
  anchorSource: string | null;
  scheduledAt: Date;
  sentAt: Date | null;
  deliveredAt: Date | null;
  attempts: number;
  errorCode: number | null;
  errorMessage: string | null;
  templateId: string | null;
  createdAt: Date;
}

export interface CareFeedbackListRow {
  id: string;
  messageId: string;
  rating: number;
  comment: string | null;
  receivedAt: Date;
  handlingStatus: string;
  handledBy: string | null;
  handledAt: Date | null;
  handlingNote: string | null;
  phone: string | null;
  caseId: string | null;
  caseCode: string | null;
  licensePlate: string | null;
  customerName: string | null;
  overdue: boolean;
}

/**
 * Điều kiện tìm theo số RO, biển số, tên khách, SĐT (bỏ số 0 đầu để khớp dạng `84...`).
 * Câu SQL dùng bí danh `m` (tin), `c` (phiếu), `gc` (khách); `withReception` thêm `vr` (phiếu tiếp nhận).
 */
function addSearch(
  where: string[],
  params: unknown[],
  raw: string | undefined,
  withReception = false,
) {
  const search = raw?.trim();
  if (!search) return;
  params.push(`%${search}%`);
  const like = `$${params.length}`;
  const digits = search.replace(/\D/g, '').replace(/^0/, '');
  let phoneSql = '';
  if (digits) {
    params.push(`%${digits}%`);
    phoneSql = ` OR m.phone LIKE $${params.length}`;
  }
  where.push(
    `(c.case_code ILIKE ${like} OR c.license_plate ILIKE ${like} OR gc.name ILIKE ${like}${phoneSql}${
      withReception
        ? ` OR vr.reception_no ILIKE ${like} OR vr.license_plate ILIKE ${like}`
        : ''
    })`,
  );
}

export interface CareNotifyRecipient {
  id: string;
  email: string;
  fullName: string | null;
}

/** Số tài khoản tối đa trả cho ô chọn người nhận báo đánh giá. */
export const CARE_RECIPIENTS_LIMIT = 500;

interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Đọc nhật ký tin và đánh giá (kèm số RO, biển số, tên khách). Không trả token hay dữ liệu Zalo khác. */
@Injectable()
export class CareQueryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listMessages(
    query: QueryCareMessagesDto,
  ): Promise<Page<CareMessageListRow>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (query.status?.length) add('m.status = ANY(?)', query.status);
    if (query.campaign?.length) add('m.campaign = ANY(?)', query.campaign);
    if (query.caseId) add('m.case_id = ?', query.caseId);
    addSearch(where, params, query.search, true);
    params.push(pageSize, (page - 1) * pageSize);
    const rows: (CareMessageListRow & { total: string })[] =
      await this.dataSource.query(
        `SELECT m.id, m.campaign, m.status, m.skip_reason AS "skipReason", m.phone,
           m.case_id AS "caseId", c.case_code AS "caseCode",
           m.reception_id AS "receptionId", vr.reception_no AS "receptionNo",
           COALESCE(c.license_plate, vr.license_plate) AS "licensePlate",
           m.customer_id AS "customerId", gc.name AS "customerName",
           m.anchor_at AS "anchorAt", m.anchor_source AS "anchorSource",
           m.scheduled_at AS "scheduledAt", m.sent_at AS "sentAt", m.delivered_at AS "deliveredAt",
           m.attempts, m.error_code AS "errorCode", m.error_message AS "errorMessage",
           m.template_id AS "templateId", m.created_at AS "createdAt",
           COUNT(*) OVER() AS total
         FROM customer_care_messages_garage m
         LEFT JOIN cases_garage c ON c.id = m.case_id
         LEFT JOIN vehicle_receptions_garage vr ON vr.id = m.reception_id
         LEFT JOIN garage_customers gc ON gc.id = m.customer_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY m.created_at DESC, m.id
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
    return {
      items: rows.map(({ total: _total, ...row }) => row),
      total: Number(rows[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  async listFeedbacks(
    query: QueryCareFeedbacksDto,
  ): Promise<Page<CareFeedbackListRow>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.handlingStatus?.length) {
      params.push(query.handlingStatus);
      where.push(`f.handling_status = ANY($${params.length})`);
    }
    addSearch(where, params, query.search);
    if (query.maxRating) {
      params.push(query.maxRating);
      where.push(`f.rating <= $${params.length}`);
    }
    params.push(pageSize, (page - 1) * pageSize);
    const rows: (CareFeedbackListRow & { total: string })[] =
      await this.dataSource.query(
        `SELECT f.id, f.message_id AS "messageId", f.rating, f.comment,
           f.received_at AS "receivedAt", f.handling_status AS "handlingStatus",
           f.handled_by AS "handledBy", f.handled_at AS "handledAt", f.handling_note AS "handlingNote",
           m.phone, f.case_id AS "caseId", c.case_code AS "caseCode",
           c.license_plate AS "licensePlate", gc.name AS "customerName",
           (f.handling_status = 'NEW'
             AND f.received_at < now() - make_interval(hours => ${CARE_FEEDBACK_DEADLINE_HOURS})) AS overdue,
           COUNT(*) OVER() AS total
         FROM customer_care_feedbacks_garage f
         JOIN customer_care_messages_garage m ON m.id = f.message_id
         LEFT JOIN cases_garage c ON c.id = f.case_id
         LEFT JOIN garage_customers gc ON gc.id = f.customer_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY f.received_at DESC, f.id
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
    return {
      items: rows.map(({ total: _total, ...row }) => row),
      total: Number(rows[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  /** Tài khoản đang hoạt động để chọn người nhận báo đánh giá (chỉ id, email, tên). */
  listNotifyRecipients(): Promise<CareNotifyRecipient[]> {
    return this.dataSource.query(
      `SELECT id, email, full_name AS "fullName" FROM users_management
       WHERE is_deleted = false AND status = 'ACTIVE'
       ORDER BY email
       LIMIT $1`,
      [CARE_RECIPIENTS_LIMIT],
    );
  }
}
