import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { buildPagination } from '@/common/utils/paginated-result';
import { toMoney } from '@/v2/core/flows/debts';
import type {
  TimeHorizonCaseItem,
  TimeHorizonCasesResponse,
  TimeHorizonTopPartner,
} from '../dto/time-horizon-cases.types';
import { toTextArray } from '../helpers/debt-group-row.mapper';
import type { DebtGroupBy } from '../helpers/debt-group.sql';
import { getHorizonTitle } from '../helpers/garage-debts-horizon.helper';
import { parseDebtDate } from '../helpers/garage-debt-date.helper';
import {
  buildHorizonCasesQuery,
  buildHorizonTopQuery,
} from '../helpers/ledger-horizon.helper';
import { debtLedgerScope } from './debt-group-query.service';

export interface TimeHorizonCasesFilter {
  horizon: string;
  /** Chi nhánh ERP (không bắt buộc); không có thì mọi chi nhánh. */
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: string;
  /** Cách gộp bảng top; mặc định theo xe. */
  groupBy?: DebtGroupBy;
}

/** Cột sắp xếp cho phép (alias của `g`). Giá trị lạ dùng `agingDays`. */
const SORT_COLUMNS: Record<string, string> = {
  agingDays: 'g."agingDays"',
  totalAmount: 'g."totalAmount"',
  balanceAmount: 'g."balanceAmount"',
  completionDate: 'g."completionDate"',
  soChungTu: 'g."soChungTu"',
  customerName: 'g."customerName"',
};

type Row = Record<string, unknown>;
const num = (v: unknown) => toMoney(v as string | number | null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const text = (v: unknown) => str(v) ?? '';
const PARTNER_TYPE = {
  vehicle: 'VEHICLE',
  customer: 'CUSTOMER',
  party: 'PARTY',
} as const;

/**
 * Phiếu phải thu theo mốc thời gian (drawer analytics), đọc sổ nợ `debts_garage`. Mốc tính trên ngày tính
 * nợ, cùng cách với thẻ mốc của analytics. Bản cũ: `legacyKgaraTimeHorizonCases` (@deprecated).
 */
@Injectable()
export class TimeHorizonCasesService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async findCases(
    input: TimeHorizonCasesFilter,
  ): Promise<TimeHorizonCasesResponse> {
    const scope = debtLedgerScope({
      branchId: input.branchId,
      from: parseDebtDate(input.dateFrom, 'date_from'),
      to: parseDebtDate(input.dateTo, 'date_to'),
    });
    const page = Math.max(1, Math.floor(input.page ?? 1) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, Math.floor(input.pageSize ?? 20) || 20),
    );
    const groupBy = input.groupBy ?? 'vehicle';

    const base = buildHorizonCasesQuery(this.ds, scope, input.horizon);
    const keyword = input.search?.trim();
    if (keyword) {
      base.where(
        '(g."soChungTu" ILIKE :kw OR g."customerName" ILIKE :kw OR g."bienSoXe" ILIKE :kw)',
        { kw: `%${keyword}%` },
      );
    }
    const sort = SORT_COLUMNS[input.sortBy ?? ''] ?? SORT_COLUMNS.agingDays;
    const dir =
      (input.sortOrder ?? '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const [sum, items, top] = await Promise.all([
      base
        .clone()
        .select('COALESCE(SUM(g."totalAmount"), 0)::numeric', 'total')
        .addSelect('COALESCE(SUM(g."paidAmount"), 0)::numeric', 'paid')
        .addSelect('COALESCE(SUM(g."balanceAmount"), 0)::numeric', 'balance')
        .addSelect('COUNT(*)::int', 'cnt')
        .getRawOne<Row>(),
      base
        .clone()
        .select('g.*')
        .orderBy(sort, dir)
        .addOrderBy('g.id', 'ASC')
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany<Row>(),
      buildHorizonTopQuery(
        this.ds,
        scope,
        input.horizon,
        groupBy,
      ).getRawMany<Row>(),
    ]);

    const balance = num(sum?.balance);
    const total = Number(sum?.cnt) || 0;
    return {
      items: items.map(toItem),
      pagination: buildPagination(page, pageSize, total),
      extraData: {
        summary: {
          horizon: input.horizon,
          horizonLabel: getHorizonTitle(input.horizon),
          receivableAmount: balance,
          receivableTotalAmount: num(sum?.total),
          receivedAmount: num(sum?.paid),
          receivableCount: total,
          topPartners: top.map((r) => toTopPartner(r, groupBy, balance)),
        },
      },
    };
  }
}

function toTopPartner(
  r: Row,
  groupBy: DebtGroupBy,
  horizonBalance: number,
): TimeHorizonTopPartner {
  const key = String(r.group_key);
  const balance = num(r.balance);
  const code = groupBy === 'vehicle' ? key : key.slice(key.indexOf('|') + 1);
  return {
    groupBy,
    groupKey: key,
    licensePlates: toTextArray(r.license_plates),
    accountKey: text(r.account_key),
    partnerCode: code.startsWith('case:') ? 'UNKNOWN' : code,
    partnerName:
      groupBy === 'vehicle'
        ? text(r.customer_names) || text(r.group_label)
        : text(r.group_label),
    partnerType: PARTNER_TYPE[groupBy],
    balanceAmount: balance,
    caseCount: Number(r.cnt) || 0,
    sharePercentage:
      horizonBalance > 0
        ? Math.round((balance / horizonBalance) * 1000) / 10
        : 0,
  };
}

function toItem(r: Row): TimeHorizonCaseItem {
  return {
    id: String(r.id),
    caseId: str(r.caseId),
    soChungTu: str(r.soChungTu),
    bienSoXe: str(r.bienSoXe),
    accountKey: text(r.accountKey),
    customerCode: str(r.customerCode),
    customerName: str(r.customerName),
    direction: 'OUT',
    totalAmount: num(r.totalAmount),
    paidAmount: num(r.paidAmount),
    balanceAmount: num(r.balanceAmount),
    completionDate: str(r.completionDate),
    agingDays: Number(r.agingDays) || 0,
    branchExternalId: str(r.branchExternalId),
    status: text(r.status),
    description: text(r.description),
  };
}
