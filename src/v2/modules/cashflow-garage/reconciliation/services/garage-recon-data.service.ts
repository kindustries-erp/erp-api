import { HttpException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { assertGarageCommissionCase } from '../../rules/commission-voucher.guard';
import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import {
  reconEntityKey,
  type GarageReconCaseState,
  type GarageReconChange,
  type GarageReconCurrent,
} from '../helpers/garage-recon-changes.helper';
import { voucherTexts } from '../helpers/garage-recon-snapshot.helper';
import {
  GARAGE_RECON_CASES_SQL,
  GARAGE_RECON_CASE_STATES_SQL,
  GARAGE_RECON_MANAGEMENTS_SQL,
  GARAGE_RECON_VOUCHERS_SQL,
} from '../helpers/garage-recon.sql';
import type {
  GarageReconCaseInfo,
  GarageReconVoucherRow,
} from '../helpers/garage-recon.types';

/** Phạm vi file: kỳ + chi nhánh, hoặc danh sách PDV. */
export interface GarageReconScope {
  branchId: string | null;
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
export class GarageReconDataService {
  constructor(private readonly dataSource: DataSource) {}

  async cases(
    scope: GarageReconScope,
    limit: number,
  ): Promise<GarageReconCaseInfo[]> {
    const rows = (await this.dataSource.query(GARAGE_RECON_CASES_SQL, [
      scope.branchId,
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
  ): Promise<GarageReconVoucherRow[]> {
    if (!caseIds.length) return [];
    const rows = (await manager.query(GARAGE_RECON_VOUCHERS_SQL, [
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
  ): Promise<GarageReconCurrent> {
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
  ): Promise<Map<string, GarageReconCaseState>> {
    if (!caseIds.length) return new Map();
    const rows = (await manager.query(GARAGE_RECON_CASE_STATES_SQL, [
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
    const rows = (await this.dataSource.query(GARAGE_RECON_MANAGEMENTS_SQL, [
      unique,
    ])) as ManagementRowForGarage[];
    return new Map(rows.map((r) => [r.voucher_code, r]));
  }

  /** Phiếu chi hoa hồng 6.x chỉ hợp lệ khi PDV có khoản đó (cần đọc DB). */
  async commissionErrors(
    changes: GarageReconChange[],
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
