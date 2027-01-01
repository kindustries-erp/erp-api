import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { TAX_INVOICE_STATUS } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { RbacAccessService } from '@/v2/core/platform/rbac';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import { canReadDebtInvoices } from '../../helpers/debt-invoice-access.helper';
import { RECONCILIATION_GARAGE_MAX_SOURCE_ROWS } from '../helpers/reconciliation-garage-columns';
import {
  WORK_CASE_FLAGS_SQL,
  WORK_CASH_SHARES_SQL,
  WORK_DEBT_ROOMS_SQL,
  WORK_DEBTS_SQL,
  WORK_FIND_INVOICES_SQL,
  WORK_INVOICE_LINKS_SQL,
  WORK_INVOICE_SHARES_SQL,
  WORK_INVOICES_SQL,
  WORK_INVOICE_USES_SQL,
  WORK_OUTSIDE_INVOICES_SQL,
  WORK_OUTSIDE_STATEMENTS_SQL,
  WORK_STATEMENTS_SQL,
  WORK_VOUCHERS_SQL,
} from '../helpers/reconciliation-garage-sources.sql';
import type {
  WorkDebtRoom,
  WorkInvoiceMatch,
  WorkInvoiceUse,
} from '../helpers/reconciliation-garage-work-checks.helper';
import {
  WORK_STOCK_LABELS,
  type WorkAccess,
  type WorkCashShare,
  type WorkCategory,
  type WorkDebt,
  type WorkInvoice,
  type WorkInvoiceLink,
  type WorkInvoiceShare,
  type WorkInvoiceState,
  type WorkOutsideUse,
  type WorkSources,
  type WorkStatement,
  type WorkVoucher,
} from '../helpers/reconciliation-garage-work.types';
import type { ReconciliationGarageCaseInfo } from '../helpers/reconciliation-garage.types';

export interface WorkPeriod {
  from: string;
  to: string;
}

export interface WorkCaseFlags {
  insurer: string;
  issuesInvoice: boolean;
  /** Tiền công, phụ tùng theo dòng báo giá; dùng cho phiếu chưa ghi doanh thu. */
  service: number;
  parts: number;
}

interface DebtSqlRow {
  id: string;
  caseId: string;
  partyType: string;
  partyKey: string;
  partyCode: string;
  partyName: string;
  amount: number;
  outstanding: number;
}

interface InvoiceSqlRow {
  id: string;
  direction: 'IN' | 'OUT';
  date: string;
  serialNo: string;
  invoiceNo: string;
  party: string;
  taxCode: string;
  sellerTaxCode: string;
  vatRate: number;
  vat: number;
  total: number;
  taxStatus: number | null;
  adjustment: number;
  isLinkedAdjustment: boolean;
}

const CATEGORY: Record<string, WorkCategory> = {
  CUSTOMER: 'CUSTOMER',
  INSURER: 'INSURER',
  SUPPLIER: 'SUPPLIER',
};
const STOCK_CODE = 'VAT_TU_KHO';

/** Tên đối tượng của khoản; không để trống vì công thức cộng theo tên. */
function debtParty(
  row: DebtSqlRow,
  info: ReconciliationGarageCaseInfo | undefined,
  insurer: string,
): string {
  if (row.partyType === 'SUPPLIER' && !row.partyKey) {
    return row.partyCode === STOCK_CODE
      ? WORK_STOCK_LABELS[0]
      : WORK_STOCK_LABELS[1];
  }
  if (row.partyName) return row.partyName;
  if (row.partyType === 'INSURER') return insurer || 'Bảo hiểm';
  if (row.partyType === 'CUSTOMER') return info?.customer || 'Khách hàng';
  return row.partyCode || row.partyKey || 'Chưa rõ';
}

/** Cùng phiếu, cùng hạng mục, cùng tên thì thêm mã để công thức không cộng lẫn hai khoản. */
function distinctParties(debts: WorkDebt[]): WorkDebt[] {
  const seen = new Set<string>();
  return debts.map((d) => {
    const key = (party: string) =>
      `${d.caseId}|${d.category}|${party.toLowerCase()}`;
    let party = d.party;
    for (let n = 2; seen.has(key(party)); n++) party = `${d.party} (${n})`;
    seen.add(key(party));
    return { ...d, party };
  });
}

function invoiceState(row: InvoiceSqlRow): WorkInvoiceState {
  if (row.isLinkedAdjustment) return 'Đã ghép điều chỉnh';
  switch (Number(row.taxStatus)) {
    case TAX_INVOICE_STATUS.REPLACED:
      return 'Bị thay thế';
    case TAX_INVOICE_STATUS.CANCELLED:
      return 'Đã hủy';
    case TAX_INVOICE_STATUS.ADJUSTMENT:
      return 'Chưa ghép điều chỉnh';
    case TAX_INVOICE_STATUS.ADJUSTED:
      return 'Đã điều chỉnh';
    default:
      return 'Hợp lệ';
  }
}

/** Mã hiện trên sheet: ký hiệu và số; trùng với hóa đơn khác thì thêm MST người bán. */
function invoiceCodes(rows: InvoiceSqlRow[]): Map<string, string> {
  const base = (r: InvoiceSqlRow) =>
    [r.serialNo, r.invoiceNo].filter(Boolean).join('-') || r.id;
  const count = new Map<string, number>();
  for (const r of rows) {
    const code = base(r).toLowerCase();
    count.set(code, (count.get(code) ?? 0) + 1);
  }
  return new Map(
    rows.map((r) => {
      const code = base(r);
      return [
        r.id,
        (count.get(code.toLowerCase()) ?? 0) > 1 && r.sellerTaxCode
          ? `${code}-${r.sellerTaxCode}`
          : code,
      ];
    }),
  );
}

/** Đọc khoản nợ, thu chi, hóa đơn, sao kê cho các sheet đối soát mới. Chỉ đọc. */
@Injectable()
export class ReconciliationGarageSourcesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rbac: RbacAccessService,
    private readonly statementAccess: CashflowSourceAccessService,
  ) {}

  /** Chứng từ người gọi được xem. File không lọc chi nhánh nên quyền hóa đơn giới hạn chi nhánh thì không xem được. */
  async access(userId: string | null): Promise<WorkAccess> {
    if (!userId) return { invoices: false, bank: false, cash: false };
    const [invoices, sources] = await Promise.all([
      canReadDebtInvoices(this.rbac, userId, undefined),
      this.statementAccess.allowedSources(userId),
    ]);
    return {
      invoices,
      bank: sources.includes('BANK'),
      cash: sources.includes('CASH'),
    };
  }

  async caseFlags(caseIds: string[]): Promise<Map<string, WorkCaseFlags>> {
    const rows = await this.query<WorkCaseFlags & { id: string }>(
      WORK_CASE_FLAGS_SQL,
      [caseIds],
    );
    return new Map(rows.map((r) => [r.id, r]));
  }

  async load(
    cases: ReconciliationGarageCaseInfo[],
    flags: Map<string, WorkCaseFlags>,
    period: WorkPeriod,
    access: WorkAccess,
    /** Khoảng ngày của hóa đơn, sao kê. Rộng hơn kỳ thì kèm phần đã dùng ở phiếu ngoài kỳ. */
    documents: WorkPeriod | null = null,
  ): Promise<WorkSources> {
    const caseIds = cases.map((c) => c.id);
    const range = [period.from, period.to];
    const wide = documents ? [documents.from, documents.to] : range;
    const limit = RECONCILIATION_GARAGE_MAX_SOURCE_ROWS + 1;
    const [debtRows, vouchers, cash, invoiceShares, invoiceLinks] =
      await Promise.all([
        this.query<DebtSqlRow>(WORK_DEBTS_SQL, [caseIds]),
        this.query<WorkVoucher>(WORK_VOUCHERS_SQL, [caseIds, ...range, limit]),
        this.query<WorkCashShare>(WORK_CASH_SHARES_SQL, [caseIds]),
        access.invoices
          ? this.query<WorkInvoiceShare>(WORK_INVOICE_SHARES_SQL, [caseIds])
          : [],
        access.invoices
          ? this.query<WorkInvoiceLink>(WORK_INVOICE_LINKS_SQL, [caseIds])
          : [],
      ]);
    assertSize(vouchers, 'thu chi');
    const invoiceIds = [
      ...new Set([...invoiceShares, ...invoiceLinks].map((x) => x.invoiceId)),
    ];
    const statementCodes = vouchers.flatMap((v) => v.statementCode ?? []);
    const sources = [
      ...(access.bank ? ['BANK'] : []),
      ...(access.cash ? ['CASH'] : []),
    ];
    const [out, into, statements] = await Promise.all([
      this.invoiceRows(access, [invoiceIds, ...wide, 'OUT', limit]),
      this.invoiceRows(access, [invoiceIds, ...wide, 'IN', limit]),
      sources.length
        ? this.query<WorkStatement>(WORK_STATEMENTS_SQL, [
            statementCodes,
            ...wide,
            sources,
            limit,
          ])
        : [],
    ]);
    assertSize(out, 'hóa đơn đầu ra');
    assertSize(into, 'hóa đơn đầu vào');
    assertSize(statements, 'sao kê');
    const visible = new Set(statements.map((s) => s.code));
    const infos = new Map(cases.map((c) => [c.id, c]));
    const invoices = toInvoices([...out, ...into]);
    return {
      debts: distinctParties(
        debtRows.map(({ partyCode: _code, partyName: _name, ...row }) => ({
          ...row,
          category: CATEGORY[row.partyType] ?? 'COMMISSION',
          party: debtParty(
            { ...row, partyCode: _code, partyName: _name },
            infos.get(row.caseId),
            flags.get(row.caseId)?.insurer ?? '',
          ),
        })),
      ),
      vouchers: vouchers.map((v) => ({
        ...v,
        // Dòng tiền thuộc nguồn không được xem thì không để lộ mã.
        statementCode:
          v.statementCode && visible.has(v.statementCode)
            ? v.statementCode
            : null,
      })),
      invoices,
      statements,
      cash,
      invoiceShares,
      invoiceLinks,
      ...(documents
        ? { outside: await this.outside(caseIds, invoices, statements) }
        : {}),
    };
  }

  /** Phần chứng từ đã dùng ở phiếu dịch vụ ngoài phạm vi, theo mã chứng từ. */
  private async outside(
    caseIds: string[],
    invoices: WorkInvoice[],
    statements: WorkStatement[],
  ): Promise<NonNullable<WorkSources['outside']>> {
    const read = async (sql: string, items: { id: string; code: string }[]) => {
      if (!items.length) return new Map<string, WorkOutsideUse>();
      const codes = new Map(items.map((x) => [x.id, x.code]));
      const rows = await this.query<WorkOutsideUse & { id: string }>(sql, [
        [...codes.keys()],
        caseIds,
      ]);
      return new Map(
        rows.map((r) => [
          codes.get(r.id)!,
          { amount: r.amount, cases: r.cases ?? [] },
        ]),
      );
    };
    const [invoice, statement] = await Promise.all([
      read(WORK_OUTSIDE_INVOICES_SQL, invoices),
      read(WORK_OUTSIDE_STATEMENTS_SQL, statements),
    ]);
    return { invoice, statement };
  }

  /** `<chiều>|<mã>` → hóa đơn khớp. */
  async findInvoices(
    wanted: string[],
  ): Promise<Map<string, WorkInvoiceMatch[]>> {
    const keys = [...new Set(wanted)];
    const found = new Map<string, WorkInvoiceMatch[]>(keys.map((k) => [k, []]));
    if (!keys.length) return found;
    const rows = await this.query<WorkInvoiceMatch & { idx: number }>(
      WORK_FIND_INVOICES_SQL,
      [
        keys.map((k) => k.slice(k.indexOf('|') + 1)),
        keys.map((k) => k.split('|')[0]),
      ],
    );
    for (const { idx, ...match } of rows) found.get(keys[idx - 1])?.push(match);
    return found;
  }

  /** Cách các hóa đơn đang gắn với hạng mục, cùng thứ tự đầu vào; không còn gắn thì `undefined`. */
  async invoiceUses(
    wanted: { caseId: string; invoiceId: string; debtId: string | null }[],
    manager?: EntityManager,
  ): Promise<(WorkInvoiceUse | undefined)[]> {
    if (!wanted.length) return [];
    const rows = (await (manager ?? this.dataSource).query(
      WORK_INVOICE_USES_SQL,
      [
        wanted.map((w) => w.caseId),
        wanted.map((w) => w.invoiceId),
        wanted.map((w) => w.debtId),
      ],
    )) as (WorkInvoiceUse & { idx: number })[];
    const found = new Map(rows.map(({ idx, ...use }) => [idx - 1, use]));
    return wanted.map((_, i) => {
      const use = found.get(i);
      return use && (use.linkId || use.allocations.length) ? use : undefined;
    });
  }

  /** Phần dòng tiền đã cấn hóa đơn của phiếu ngoài `caseIds` mà chưa có phiếu thu chi, theo id dòng tiền. */
  async invoicedOnly(
    lineIds: string[],
    caseIds: string[],
  ): Promise<Map<string, number>> {
    if (!lineIds.length) return new Map();
    const rows = await this.query<{ id: string; invoicedOnly: number }>(
      WORK_OUTSIDE_STATEMENTS_SQL,
      [lineIds, caseIds],
    );
    return new Map(rows.map((r) => [r.id, r.invoicedOnly]));
  }

  async debtRooms(debtIds: string[]): Promise<Map<string, WorkDebtRoom>> {
    const ids = [...new Set(debtIds)];
    if (!ids.length) return new Map();
    const rows = await this.query<WorkDebtRoom & { id: string }>(
      WORK_DEBT_ROOMS_SQL,
      [ids],
    );
    return new Map(rows.map((r) => [r.id, r]));
  }

  private invoiceRows(access: WorkAccess, params: unknown[]) {
    return access.invoices
      ? this.query<InvoiceSqlRow>(WORK_INVOICES_SQL, params)
      : Promise.resolve([]);
  }

  private async query<T>(sql: string, params: unknown[]): Promise<T[]> {
    return (await this.dataSource.query(sql, params)) as T[];
  }
}

function toInvoices(rows: InvoiceSqlRow[]): WorkInvoice[] {
  const codes = invoiceCodes(rows);
  return rows.map((r) => ({
    id: r.id,
    code: codes.get(r.id)!,
    direction: r.direction,
    date: r.date,
    party: r.party,
    taxCode: r.taxCode,
    preTax: Math.round((r.total - r.vat) * 100) / 100,
    vatRate: r.vatRate,
    vat: r.vat,
    adjustment: r.adjustment,
    state: invoiceState(r),
  }));
}

function assertSize(rows: unknown[], label: string): void {
  if (rows.length > RECONCILIATION_GARAGE_MAX_SOURCE_ROWS) {
    throw new BadRequestException(
      `Kỳ này có hơn ${RECONCILIATION_GARAGE_MAX_SOURCE_ROWS} dòng ${label}, hãy thu hẹp khoảng ngày`,
    );
  }
}
