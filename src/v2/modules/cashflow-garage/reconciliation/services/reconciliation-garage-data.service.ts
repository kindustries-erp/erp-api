import { HttpException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { assertGarageCommissionCase } from '../../rules/commission-voucher.guard';
import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import {
  reconEntityKey,
  type ReconciliationGarageCaseState,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
} from '../helpers/reconciliation-garage-changes.helper';
import { voucherTexts } from '../helpers/reconciliation-garage-snapshot.helper';
import {
  RECONCILIATION_GARAGE_CASES_SQL,
  RECONCILIATION_GARAGE_CASE_STATES_SQL,
  RECONCILIATION_GARAGE_FIND_INVOICES_SQL,
  RECONCILIATION_GARAGE_INVOICE_LINKS_SQL,
  RECONCILIATION_GARAGE_MANAGEMENTS_SQL,
  RECONCILIATION_GARAGE_VOUCHER_LINKS_SQL,
  RECONCILIATION_GARAGE_VOUCHERS_SQL,
} from '../helpers/reconciliation-garage.sql';
import type { ReconciliationGarageVoucherLinkInfo } from '../helpers/reconciliation-garage-links.helper';
import {
  invoiceLookupKey,
  type ReconciliationGarageInvoiceCandidate,
} from '../helpers/reconciliation-garage-invoice-changes.helper';
import type {
  ReconciliationGarageCaseInfo,
  ReconciliationGarageInvoiceLinkRow,
  ReconciliationGarageVoucherRow,
} from '../helpers/reconciliation-garage.types';

/** Phạm vi file: kỳ, hoặc danh sách PDV (không lọc chi nhánh). */
export interface ReconciliationGarageScope {
  dateFrom: string | null;
  dateTo: string | null;
  caseIds: string[] | null;
}

interface CaseSqlRow {
  id: string;
  code: string;
  account_key: string;
  branch_id: string | null;
  status: string;
  plate: string;
  customer: string;
  case_date: string;
  case_total: number;
  received: number;
  outstanding: number;
}

interface VoucherSqlRow {
  case_id: string;
  voucher_id: string;
  voucher_code: string;
  voucher_type: 'RECEIPT' | 'PAYMENT';
  trans_date: string;
  payer_type: 'KH' | 'BH' | null;
  partner_name: string | null;
  amount: number;
  payment_method: string | null;
  management_code: string | null;
  payment_content: string | null;
  status: string;
  note: string | null;
  source: string;
}

/** Đọc PDV, phiếu và dòng tiền cho đối chiếu. Chỉ đọc. */
@Injectable()
export class ReconciliationGarageDataService {
  constructor(private readonly dataSource: DataSource) {}

  async cases(
    scope: ReconciliationGarageScope,
    limit: number,
  ): Promise<ReconciliationGarageCaseInfo[]> {
    const rows = (await this.dataSource.query(RECONCILIATION_GARAGE_CASES_SQL, [
      scope.dateFrom,
      scope.dateTo,
      scope.caseIds,
      limit,
    ])) as CaseSqlRow[];
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      accountKey: r.account_key,
      branchId: r.branch_id,
      status: r.status,
      plate: r.plate,
      customer: r.customer,
      caseDate: r.case_date,
      caseTotal: Number(r.case_total),
      received: Number(r.received),
      outstanding: Number(r.outstanding),
    }));
  }

  async vouchers(
    caseIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ReconciliationGarageVoucherRow[]> {
    if (!caseIds.length) return [];
    const rows = (await manager.query(RECONCILIATION_GARAGE_VOUCHERS_SQL, [
      caseIds,
    ])) as VoucherSqlRow[];
    return rows.map((r) => ({
      caseId: r.case_id,
      voucherId: r.voucher_id,
      voucherCode: r.voucher_code,
      voucherType: r.voucher_type,
      transDate: r.trans_date,
      payerType: r.payer_type,
      partnerName: r.partner_name,
      amount: Number(r.amount),
      paymentMethod: r.payment_method,
      managementCode: r.management_code,
      paymentContent: r.payment_content,
      status: r.status,
      note: r.note,
      source: r.source,
    }));
  }

  /** Phiếu hiện tại theo PDV, dạng ô điền để so với ảnh chụp. */
  async current(
    caseIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ReconciliationGarageCurrent> {
    const vouchers = new Map<string, ReturnType<typeof voucherTexts>>();
    const groups = new Map<string, string[]>(caseIds.map((id) => [id, []]));
    for (const v of await this.vouchers(caseIds, manager)) {
      const key = reconEntityKey(v.caseId, v.voucherId);
      vouchers.set(key, voucherTexts(v));
      groups.get(v.caseId)?.push(key);
    }
    return { vouchers, groups };
  }

  async caseStates(
    caseIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Map<string, ReconciliationGarageCaseState>> {
    if (!caseIds.length) return new Map();
    const rows = (await manager.query(RECONCILIATION_GARAGE_CASE_STATES_SQL, [
      caseIds,
    ])) as {
      id: string;
      status: string;
      branch_id: string | null;
      is_deleted: boolean;
    }[];
    return new Map(
      rows.map((r) => [
        r.id,
        { status: r.status, branchId: r.branch_id, isDeleted: r.is_deleted },
      ]),
    );
  }

  async managements(
    codes: string[],
  ): Promise<Map<string, ManagementRowForGarage>> {
    const unique = [...new Set(codes.filter(Boolean))];
    if (!unique.length) return new Map();
    const rows = (await this.dataSource.query(
      RECONCILIATION_GARAGE_MANAGEMENTS_SQL,
      [unique],
    )) as ManagementRowForGarage[];
    return new Map(rows.map((r) => [r.voucher_code, r]));
  }

  /** Phiếu có sẵn sẽ được gắn dòng tiền (theo id phiếu). */
  async voucherLinkInfos(
    voucherIds: string[],
  ): Promise<Map<string, ReconciliationGarageVoucherLinkInfo>> {
    const ids = [...new Set(voucherIds.filter(Boolean))];
    if (!ids.length) return new Map();
    const rows = (await this.dataSource.query(
      RECONCILIATION_GARAGE_VOUCHER_LINKS_SQL,
      [ids],
    )) as {
      id: string;
      voucher_type: 'RECEIPT' | 'PAYMENT';
      amount: number;
      status: string;
      is_deleted: boolean;
      management_id: string | null;
    }[];
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          voucherType: r.voucher_type,
          amount: Number(r.amount),
          status: r.status,
          isDeleted: r.is_deleted,
          managementId: r.management_id,
        },
      ]),
    );
  }

  /** Hóa đơn đang gắn với các PDV. */
  async invoiceLinks(
    caseIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ReconciliationGarageInvoiceLinkRow[]> {
    if (!caseIds.length) return [];
    const rows = (await manager.query(RECONCILIATION_GARAGE_INVOICE_LINKS_SQL, [
      caseIds,
    ])) as {
      case_id: string;
      link_id: string;
      invoice_id: string;
      link_type: 'IN' | 'OUT';
      serial_no: string;
      invoice_no: string;
      seller_tax_code: string;
    }[];
    return rows.map((r) => ({
      caseId: r.case_id,
      linkId: r.link_id,
      invoiceId: r.invoice_id,
      linkType: r.link_type,
      serialNo: r.serial_no,
      invoiceNo: r.invoice_no,
      sellerTaxCode: r.seller_tax_code,
    }));
  }

  /** PDV → id hóa đơn đang gắn. */
  async linkedInvoices(caseIds: string[]): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>();
    for (const l of await this.invoiceLinks(caseIds)) {
      const set = out.get(l.caseId) ?? new Set<string>();
      set.add(l.invoiceId);
      out.set(l.caseId, set);
    }
    return out;
  }

  /** Tra hóa đơn chưa xóa cho các dòng thêm: `invoiceLookupKey` → id khớp. */
  async findInvoices(
    candidates: ReconciliationGarageInvoiceCandidate[],
  ): Promise<Map<string, string[]>> {
    const keys = [...new Set(candidates.map(invoiceLookupKey))];
    const out = new Map<string, string[]>(keys.map((k) => [k, []]));
    if (!keys.length) return out;
    const parts = keys.map((k) => k.split('|'));
    const rows = (await this.dataSource.query(
      RECONCILIATION_GARAGE_FIND_INVOICES_SQL,
      [
        parts.map((p) => p[0]),
        parts.map((p) => p[1]),
        parts.map((p) => p[2]),
        parts.map((p) => p[3]),
      ],
    )) as { idx: number; id: string }[];
    for (const r of rows) out.get(keys[r.idx - 1])?.push(r.id);
    return out;
  }

  /** Phiếu chi hoa hồng 6.x chỉ hợp lệ khi PDV có khoản đó (cần đọc DB). */
  async commissionErrors(
    changes: ReconciliationGarageChange[],
  ): Promise<Map<number, string>> {
    const errors = new Map<number, string>();
    for (const c of changes) {
      if (c.kind !== 'CREATE' || !c.draft) continue;
      try {
        await assertGarageCommissionCase(this.dataSource.manager, {
          voucherType: c.draft.voucherType,
          paymentStatus: c.draft.status,
          paymentContent: c.draft.paymentContent,
          caseId: c.groupId,
        });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        errors.set(c.rowNumber ?? 0, error.message);
      }
    }
    return errors;
  }
}
