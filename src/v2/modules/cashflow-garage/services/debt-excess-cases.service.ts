import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { buildPagination } from '@/common/utils/paginated-result';
import { toMoney } from '@/v2/core/flows/debts';
import type {
  DebtExcessCaseItem,
  DebtExcessCasesResponse,
} from '../dto/debt-excess-cases.types';
import { parseDebtDate } from '../helpers/garage-debt-date.helper';
import {
  buildExcessCasesQuery,
  type DebtExcessKind,
} from '../helpers/ledger-excess.helper';
import { debtLedgerScope } from './debt-group-query.service';

export interface DebtExcessCasesFilter {
  kind: DebtExcessKind;
  /** Chi nhánh ERP (không bắt buộc); không có thì mọi chi nhánh. */
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: string;
}

/** Cột sắp xếp cho phép (alias của `g`). Giá trị lạ dùng `excessAmount`. */
const SORT_COLUMNS = new Map<string, string>(
  [
    'excessAmount',
    'totalAmount',
    'paidAmount',
    'dueBaseDate',
    'caseCode',
    'licensePlate',
    'partyNames',
  ].map((key) => [key, `g."${key}"`]),
);

type Row = Record<string, unknown>;
const num = (v: unknown) => toMoney(v as string | number | null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** Danh sách phiếu thu dư, chi dư, chi vượt phần NCC của tổng quan công nợ, đọc sổ nợ `debts_garage`. */
@Injectable()
export class DebtExcessCasesService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async findCases(
    input: DebtExcessCasesFilter,
  ): Promise<DebtExcessCasesResponse> {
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

    const base = buildExcessCasesQuery(this.ds, scope, input.kind);
    const keyword = input.search?.trim();
    if (keyword) {
      base.where(
        '(g."caseCode" ILIKE :kw OR g."licensePlate" ILIKE :kw OR g."customerName" ILIKE :kw OR g."partyNames" ILIKE :kw)',
        { kw: `%${keyword}%` },
      );
    }
    const sort = SORT_COLUMNS.get(input.sortBy ?? '') ?? 'g."excessAmount"';
    const dir =
      (input.sortOrder ?? '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const [sum, items] = await Promise.all([
      base
        .clone()
        .select('COALESCE(SUM(g."totalAmount"), 0)::numeric', 'total')
        .addSelect('COALESCE(SUM(g."paidAmount"), 0)::numeric', 'paid')
        .addSelect('COALESCE(SUM(g."excessAmount"), 0)::numeric', 'excess')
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
    ]);

    const caseCount = Number(sum?.cnt) || 0;
    return {
      items: items.map(toItem),
      pagination: buildPagination(page, pageSize, caseCount),
      extraData: {
        summary: {
          kind: input.kind,
          totalAmount: num(sum?.total),
          paidAmount: num(sum?.paid),
          excessAmount: num(sum?.excess),
          caseCount,
        },
      },
    };
  }
}

function toItem(r: Row): DebtExcessCaseItem {
  return {
    id: String(r.id),
    caseId: str(r.caseId),
    caseCode: str(r.caseCode) ?? '',
    licensePlate: str(r.licensePlate) ?? '',
    customerName: str(r.customerName) ?? '',
    partyNames: str(r.partyNames) ?? '',
    dueBaseDate: str(r.dueBaseDate),
    totalAmount: num(r.totalAmount),
    paidAmount: num(r.paidAmount),
    excessAmount: num(r.excessAmount),
  };
}
