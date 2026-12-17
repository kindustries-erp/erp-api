import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import type { CashflowPartnerGarageRow } from '../dto/query-cashflow-partner-garage.dto';
import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import {
  cleanPartnerText,
  partnerNameKey,
} from '../helpers/cashflow-partner-key.helper';

type PartnerSource = Pick<
  CashflowVoucherGarage,
  | 'voucherType'
  | 'partnerName'
  | 'payerType'
  | 'qrBankBin'
  | 'qrBankCode'
  | 'qrAccountNumber'
  | 'qrAccountName'
>;

interface PartnerDbRow {
  id: string;
  name: string;
  payer_type: string | null;
  bank_bin: string | null;
  bank_code: string | null;
  account_number: string;
  account_name: string | null;
  use_count: number;
  last_used_at: Date | null;
}

const SAVEPOINT = 'cashflow_partner_garage_upsert';

/** Thêm hoặc tăng lượt dùng đối tượng, tham số theo `toPartnerUpsertParams`. */
export const PARTNER_UPSERT_SQL = `INSERT INTO "cashflow_partners_garage" AS p
     ("name", "name_key", "payer_type", "bank_bin", "bank_code", "account_number",
      "account_name", "use_count", "last_used_at")
   VALUES ($1, $2, $3, $4, $5, $6, $7, 1, now())
   ON CONFLICT ("name_key", "account_number") WHERE "is_deleted" = false
   DO UPDATE SET "name" = EXCLUDED."name",
                 "payer_type" = COALESCE(EXCLUDED."payer_type", p."payer_type"),
                 "bank_bin" = COALESCE(EXCLUDED."bank_bin", p."bank_bin"),
                 "bank_code" = COALESCE(EXCLUDED."bank_code", p."bank_code"),
                 "account_name" = COALESCE(EXCLUDED."account_name", p."account_name"),
                 "use_count" = p."use_count" + 1,
                 "last_used_at" = now(),
                 "updated_at" = now()`;

/** Tham số ghi danh bạ từ phiếu; null khi phiếu không có tên đối tượng. Phiếu thu chỉ ghi tên. */
export function toPartnerUpsertParams(v: PartnerSource): unknown[] | null {
  const name = cleanPartnerText(v.partnerName, 255);
  const nameKey = partnerNameKey(name);
  if (!name || !nameKey) return null;
  const isPayment = v.voucherType === 'PAYMENT';
  const account = (isPayment && cleanPartnerText(v.qrAccountNumber, 50)) || '';
  return [
    name,
    nameKey,
    isPayment ? null : cleanPartnerText(v.payerType, 10),
    account ? cleanPartnerText(v.qrBankBin, 10) : null,
    account ? cleanPartnerText(v.qrBankCode, 50) : null,
    account,
    account ? cleanPartnerText(v.qrAccountName, 255) : null,
  ];
}

const toRow = (r: PartnerDbRow): CashflowPartnerGarageRow => ({
  id: r.id,
  name: r.name,
  payerType: r.payer_type,
  bankBin: r.bank_bin,
  bankCode: r.bank_code,
  accountNumber: r.account_number || null,
  accountName: r.account_name,
  useCount: Number(r.use_count),
  lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
});

/**
 * Danh bạ đối tượng thu chi garage: ghi lại đối tượng (kèm tài khoản nhận của phiếu chi) mỗi lần
 * lưu phiếu, và trả gợi ý theo tên không dấu hoặc số tài khoản.
 */
@Injectable()
export class CashflowPartnerGarageService {
  private readonly logger = new Logger(CashflowPartnerGarageService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Thêm hoặc cập nhật đối tượng trong transaction của phiếu. Chạy trong SAVEPOINT: lỗi danh bạ được
   * nuốt và ghi log, không làm hỏng việc lưu phiếu.
   */
  async upsertFromVoucher(
    manager: EntityManager,
    voucher: PartnerSource,
  ): Promise<void> {
    const params = toPartnerUpsertParams(voucher);
    if (!params) return;
    await manager.query(`SAVEPOINT ${SAVEPOINT}`);
    try {
      await manager.query(PARTNER_UPSERT_SQL, params);
      await manager.query(`RELEASE SAVEPOINT ${SAVEPOINT}`);
    } catch (error) {
      await manager.query(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`);
      this.logger.warn(
        `Không ghi được danh bạ đối tượng thu chi: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Gợi ý: khớp tên không dấu (chứa chuỗi tìm) hoặc số tài khoản (bắt đầu bằng). Tên bắt đầu bằng
   * chuỗi tìm đứng trước, rồi theo số lần dùng và lần dùng gần nhất. Tìm rỗng thì trả đối tượng dùng nhiều.
   */
  async search(
    search: string | undefined,
    limit = 10,
  ): Promise<CashflowPartnerGarageRow[]> {
    const key = partnerNameKey(search);
    const account = (search ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 50);
    const rows = (await this.dataSource.query(
      `SELECT "id", "name", "payer_type", "bank_bin", "bank_code", "account_number",
              "account_name", "use_count", "last_used_at"
         FROM "cashflow_partners_garage"
        WHERE "is_deleted" = false
          AND ($1 = '' OR "name_key" LIKE '%' || $1 || '%'
               OR ($2 <> '' AND "account_number" LIKE $2 || '%'))
        ORDER BY ($1 <> '' AND "name_key" LIKE $1 || '%') DESC,
                 "use_count" DESC, "last_used_at" DESC NULLS LAST, "name"
        LIMIT $3`,
      [key, account, Math.min(Math.max(limit, 1), 20)],
    )) as PartnerDbRow[];
    return rows.map(toRow);
  }
}
