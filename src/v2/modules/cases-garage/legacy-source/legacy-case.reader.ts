import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CaseInvoiceLinkGarage } from '../entities/case-invoice-link-garage.entity';
import type { CaseLinkCounts } from '../helpers/case-list.mapper';
import { CASE_SETTLEMENT_LINES_SQL } from '../helpers/case-voucher-lines.sql';
import {
  CaseSettlementRow,
  CaseSettlementSums,
  summarizeSettlements,
} from '../rules/case-settlement.rules';
import { findOjInvoicedCaseIds } from '../rules/case-oj-debt.rules';
import { LEGACY_PAID_EXTRAS_BY_CASE_SQL } from './legacy-case-commission.sql';
import {
  NATIVE_RECEIPT_SUMS_BY_CASE_SQL,
  NATIVE_SETTLEMENT_DETAIL_SQL,
} from '../helpers/case-native-settlement.sql';

/** Một dòng cấn trừ kèm thông tin giao dịch ngân hàng hoặc sổ quỹ đã gắn. */
export interface CaseSettlementDetail {
  id: string;
  settlementType: 'RECEIPT' | 'PAYMENT';
  sourceChannel: string;
  paymentMethod: string;
  payerType: string;
  category: string | null;
  amount: number;
  /** `YYYY-MM-DD`. */
  transDate: string | null;
  partnerName: string | null;
  note: string | null;
  receiptNumber: string | null;
  bankTransactionId: string | null;
  cashflowVoucherId: string | null;
  referenceNumber: string | null;
  transactionSourceType: string | null;
  correspondentName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  cashBookName: string | null;
  createdAt: Date;
}

const SETTLEMENT_DETAIL_SQL = `
SELECT s.id, s.settlement_type AS "settlementType",
  CASE WHEN s.cashflow_management_id IS NULL THEN 'OFF_SYSTEM_MANUAL' ELSE 'ON_SYSTEM' END AS "sourceChannel",
  CASE WHEN s.payment_method IN ('Chuyển khoản', 'Chuyển khoản khác') THEN 'BANK_TRANSFER'
       WHEN s.payment_method IN ('Quẹt thẻ', 'Thẻ') THEN 'POS'
       WHEN COALESCE(s.payment_method, '') NOT IN ('', 'Tiền mặt') THEN 'OTHER'
       ELSE 'CASH' END AS "paymentMethod",
  s.payer_type AS "payerType", s.payment_content AS category, s.amount,
  s.trans_date::text AS "transDate", s.partner_name AS "partnerName", s.note,
  s.voucher_code AS "receiptNumber", s.cashflow_management_id AS "bankTransactionId",
  s.id AS "cashflowVoucherId", t.reference_number AS "referenceNumber",
  t.source_type AS "transactionSourceType", t.correspondent_name AS "correspondentName",
  b.bank_name AS "bankName", b.account_number AS "accountNumber", cb.name AS "cashBookName",
  s.created_at AS "createdAt"
FROM ${CASE_SETTLEMENT_LINES_SQL} s
JOIN cases_garage cg ON cg.id = s.case_id AND cg.origin <> 'NATIVE'
LEFT JOIN cashflow_vouchers_management t ON t.id = s.cashflow_management_id
LEFT JOIN finance_bank_accounts b ON b.id = t.bank_account_id
LEFT JOIN finance_cash_books cb ON cb.id = t.cash_book_id
WHERE s.case_id = $1
ORDER BY s.created_at DESC, s.id`;

/** Cấn trừ của nhiều vụ việc KGara ($1 = mảng id), đủ cột để tổng hợp và cảnh báo; phiếu NATIVE đọc sổ nợ. */
const SETTLEMENT_ROWS_SQL = `
SELECT s.case_id AS "caseId", s.settlement_type AS "settlementType", s.amount,
  CASE WHEN s.cashflow_management_id IS NULL THEN 'OFF_SYSTEM_MANUAL' ELSE 'ON_SYSTEM' END AS "sourceChannel",
  s.cashflow_management_id AS "bankTransactionId", s.payer_type AS "payerType"
FROM ${CASE_SETTLEMENT_LINES_SQL} s
JOIN cases_garage cg ON cg.id = s.case_id AND cg.origin <> 'NATIVE'
WHERE s.case_id = ANY($1::uuid[])`;

/** Một liên kết hóa đơn của vụ việc; các trường hóa đơn là null khi hóa đơn không còn. */
export interface CaseLinkedInvoiceDetail {
  id: string;
  invoiceId: string | null;
  linkType: string;
  note: string | null;
  createdAt: Date;
  invoiceNo: string | null;
  serialNo: string | null;
  /** `YYYY-MM-DD`. */
  invoiceDate: string | null;
  direction: string | null;
  status: string | null;
  isInvoiceDeleted: boolean;
  sellerName: string | null;
  buyerName: string | null;
  description: string | null;
  preVatAmount: number | null;
  vatAmount: number | null;
  totalAmount: number | null;
  /** Tổng cấn trừ của hóa đơn với sao kê hoặc sổ quỹ. */
  bankSettledAmount: number;
  hasBankNetOff: boolean;
}

type LinkedInvoiceRow = Omit<
  CaseLinkedInvoiceDetail,
  'preVatAmount' | 'vatAmount' | 'totalAmount' | 'bankSettledAmount'
> & {
  preVatAmount: string | null;
  vatAmount: string | null;
  totalAmount: string | null;
  bankSettledAmount: string;
};

const LINKED_INVOICE_SQL = `
SELECT l.id, l.invoice_id AS "invoiceId", l.link_type AS "linkType", l.note, l.created_at AS "createdAt",
  i.invoice_no AS "invoiceNo", i.serial_no AS "serialNo",
  i.invoice_date::text AS "invoiceDate", i.direction, i.status,
  COALESCE(i.is_deleted, false) AS "isInvoiceDeleted",
  i.seller_name AS "sellerName", i.buyer_name AS "buyerName", i.description,
  i.pre_vat_amount AS "preVatAmount", i.vat_amount AS "vatAmount",
  i.total_amount AS "totalAmount",
  COALESCE(n.amount, 0) AS "bankSettledAmount", n.amount IS NOT NULL AS "hasBankNetOff"
FROM case_invoice_links_garage l
LEFT JOIN finance_invoices i ON i.id = l.invoice_id
LEFT JOIN LATERAL (
  SELECT sum(no.amount) AS amount
  FROM finance_netoff_allocations no
  WHERE no.source_type = 'CASHFLOW' AND no.target_type = 'INVOICE'
    AND no.reversed_at IS NULL AND no.reversal_of_id IS NULL
    AND no.target_id = l.invoice_id
) n ON true
WHERE l.case_id = $1
ORDER BY l.created_at DESC, l.id`;

/** Cùng cách chọn dòng lãi gộp với projector: theo mã hồ sơ, hoặc số chứng từ cùng đơn vị KGara. */
const CASE_JOURNAL_SQL = `
SELECT p.raw_data->'journal_items' AS "journalItems"
FROM kgara_cases k
JOIN kgara_gross_profit p ON p.hd_phieu_dich_vu_id = k.hd_phieu_dich_vu_id
  OR (p.vu_viec_code = k.so_chung_tu AND p.branch_external_id = k.branch_external_id)
WHERE k.id = $1
ORDER BY p.updated_at DESC LIMIT 1`;

const toNumberOrNull = (value: string | null) =>
  value === null ? null : Number(value) || 0;

/** Một cửa đọc cấn trừ (phiếu thu chi V2), hóa đơn liên kết và luật OJ của vụ việc. */
@Injectable()
export class LegacyCaseReader {
  constructor(
    @InjectRepository(CaseInvoiceLinkGarage)
    private readonly links: Repository<CaseInvoiceLinkGarage>,
  ) {}

  /**
   * Cấn trừ thu chi và hoa hồng đã trả của từng vụ việc; vụ việc không có gì cả thì không có khóa.
   */
  async settlementSums(
    ids: string[],
  ): Promise<Map<string, CaseSettlementSums>> {
    if (!ids.length) return new Map();
    const nativeReceipts: Promise<
      { caseId: string; receipts: string; insurerReceipts: string }[]
    > = this.links.query(NATIVE_RECEIPT_SUMS_BY_CASE_SQL, [ids]);
    const paidExtras: Promise<
      { caseId: string; commissionPaid: string; supplierExcess: string }[]
    > = this.links.query(LEGACY_PAID_EXTRAS_BY_CASE_SQL, [ids]);
    const rows: Array<CaseSettlementRow & { caseId: string }> =
      await this.links.query(SETTLEMENT_ROWS_SQL, [ids]);
    const byCase = new Map<string, CaseSettlementRow[]>();
    for (const r of rows) {
      const list = byCase.get(r.caseId) ?? [];
      list.push(r);
      byCase.set(r.caseId, list);
    }
    const sums = new Map(
      [...byCase].map(([id, list]) => [id, summarizeSettlements(list)]),
    );
    for (const row of await paidExtras) {
      sums.set(row.caseId, {
        ...(sums.get(row.caseId) ?? summarizeSettlements([])),
        commissionPaid: Number(row.commissionPaid) || 0,
        supplierExcess: Number(row.supplierExcess) || 0,
      });
    }
    // Phiếu NATIVE không có cấn trừ V1: đã thu lấy từ sổ nợ V2.
    for (const row of await nativeReceipts) {
      sums.set(row.caseId, {
        ...(sums.get(row.caseId) ?? summarizeSettlements([])),
        receipts: Math.round((Number(row.receipts) || 0) * 100) / 100,
        insurerReceipts:
          Math.round((Number(row.insurerReceipts) || 0) * 100) / 100,
      });
    }
    return sums;
  }

  /** Các dòng cấn trừ của một vụ việc, mới nhất trước. Người gọi phải kiểm quyền xem vụ việc trước. */
  async settlementDetails(caseId: string): Promise<CaseSettlementDetail[]> {
    type Row = Omit<CaseSettlementDetail, 'amount'> & { amount: string };
    // Phiếu KGara đọc phiếu thu chi V2; phiếu NATIVE chỉ có phân bổ trên sổ nợ V2.
    const [vouchers, native]: [Row[], Row[]] = await Promise.all([
      this.links.query(SETTLEMENT_DETAIL_SQL, [caseId]),
      this.links.query(NATIVE_SETTLEMENT_DETAIL_SQL, [caseId]),
    ]);
    return [...vouchers, ...native].map((r) => ({
      ...r,
      amount: Number(r.amount) || 0,
    }));
  }

  /** Hóa đơn liên kết của một vụ việc, mới nhất trước. Người gọi phải kiểm quyền xem vụ việc trước. */
  async linkedInvoices(caseId: string): Promise<CaseLinkedInvoiceDetail[]> {
    const rows: LinkedInvoiceRow[] = await this.links.query(
      LINKED_INVOICE_SQL,
      [caseId],
    );
    return rows.map((r) => ({
      ...r,
      preVatAmount: toNumberOrNull(r.preVatAmount),
      vatAmount: toNumberOrNull(r.vatAmount),
      totalAmount: toNumberOrNull(r.totalAmount),
      bankSettledAmount: Number(r.bankSettledAmount) || 0,
    }));
  }

  /** Bút toán lãi gộp của vụ việc đồng bộ; không có thì null. Người gọi phải kiểm quyền trước. */
  async journalItems(caseId: string): Promise<unknown> {
    const rows: { journalItems: unknown }[] = await this.links.query(
      CASE_JOURNAL_SQL,
      [caseId],
    );
    return rows[0]?.journalItems ?? null;
  }

  /** Phiếu OJ đã gắn hóa đơn đầu ra còn hiệu lực (cùng luật công nợ OJ). */
  ojInvoicedCaseIds(
    rows: { id: string; classification: string | null }[],
  ): Promise<Set<string>> {
    return findOjInvoicedCaseIds(this.links.manager, rows);
  }

  async linkCounts(ids: string[]): Promise<Map<string, CaseLinkCounts>> {
    const map = new Map<string, CaseLinkCounts>();
    if (!ids.length) return map;
    const rows = await this.links
      .createQueryBuilder('l')
      .leftJoin(
        'finance_invoices',
        'i',
        'i.id = l.invoiceId AND COALESCE(i.is_deleted, false) = false',
      )
      .select('l.caseId', 'caseId')
      .addSelect('COUNT(*)', 'total')
      .addSelect(
        `SUM(CASE WHEN l.linkType = 'OUT' THEN 1 ELSE 0 END)`,
        'outCount',
      )
      .addSelect(
        `SUM(CASE WHEN l.linkType = 'IN' THEN 1 ELSE 0 END)`,
        'inCount',
      )
      .addSelect(
        `COALESCE(array_agg(DISTINCT NULLIF(TRIM(i.invoice_no), '')) FILTER (WHERE i.invoice_no IS NOT NULL AND TRIM(i.invoice_no) <> ''), '{}')`,
        'invoiceNumbers',
      )
      .where('l.caseId IN (:...ids)', { ids })
      .groupBy('l.caseId')
      .getRawMany<{
        caseId: string;
        total: string;
        outCount: string;
        inCount: string;
        invoiceNumbers: string[] | null;
      }>();
    for (const r of rows) {
      map.set(r.caseId, {
        total: Number(r.total) || 0,
        outCount: Number(r.outCount) || 0,
        inCount: Number(r.inCount) || 0,
        invoiceNumbers: Array.isArray(r.invoiceNumbers)
          ? [...r.invoiceNumbers].sort()
          : [],
      });
    }
    return map;
  }
}
