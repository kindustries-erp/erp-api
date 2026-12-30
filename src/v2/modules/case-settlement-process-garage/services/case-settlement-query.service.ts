import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { CaseCommandService } from '@/v2/modules/cases-garage/services/case-command.service';
import type { GarageManagementCandidatesResponse } from '@/v2/modules/cashflow-garage/dto/garage-management-line.types';
import { GarageManagementCandidatesService } from '@/v2/modules/cashflow-garage/services/garage-management-candidates.service';
import type { DebtInvoiceLineDto } from '@/v2/modules/debt-invoices-garage/dto/debt-invoices-response.types';
import {
  CASE_DEBTS_SQL,
  type CaseDebtRow,
} from '@/v2/modules/debt-invoices-garage/helpers/debt-invoices.sql';
import {
  AMOUNT_TOLERANCE,
  debtInvoiceKind,
  minus,
} from '@/v2/modules/debt-invoices-garage/rules/debt-invoices.rules';
import {
  caseIssuesInvoice,
  DebtInvoicesQueryService,
} from '@/v2/modules/debt-invoices-garage/services/debt-invoices-query.service';

import type { QuerySettlementStatementsDto } from '../dto/case-settlement-request.dto';
import type {
  CaseSettlementDto,
  SettlementOtherVoucherDto,
  SettlementReferenceDto,
  SettlementStatementsDto,
  SettlementVoucherDto,
  SettlementVoucherInvoiceDto,
} from '../dto/case-settlement-response.types';
import {
  CASE_LINE_INVOICES_SQL,
  CASE_OTHER_VOUCHERS_SQL,
  CASE_OUT_INVOICES_SQL,
  CASE_SETTLEMENT_VOUCHERS_SQL,
} from '../helpers/case-settlement.sql';
import {
  readInvoiceRoom,
  readSettlementDebt,
  readSettlementLines,
  readSettlementState,
  readStatements,
  readVoucherAmount,
  roomOf,
} from '../helpers/settlement-state.reader';
import {
  isCashMethod,
  settlementTodo,
  statementBlockedReason,
} from '../rules/settlement-line.rules';
import { planNettingByDebt } from '../rules/statement-invoice.rules';
import {
  CaseSettlementAccessService,
  type SettlementCaller,
} from './case-settlement-access.service';

interface VoucherRow {
  id: string;
  code: string;
  date: string | null;
  paymentMethod: string | null;
  voucherAmount: number;
  amount: number;
  otherDebts: number;
  lineId: string | null;
  lineCode: string | null;
  lineSource: 'BANK' | 'CASH' | null;
  lineDate: string | null;
}

type DebtVoucherRow = VoucherRow & { debtId: string };
type OtherVoucherRow = VoucherRow &
  Omit<SettlementOtherVoucherDto, keyof SettlementVoucherDto>;
type LineInvoiceRow = SettlementVoucherInvoiceDto & { lineId: string };

/** Lệch tiền coi là khớp, cùng ngưỡng với danh sách dòng tiền. */
const MATCH_EPSILON = 0.5;

function toVoucher(
  row: VoucherRow,
  sources: string[],
  invoices: LineInvoiceRow[],
): SettlementVoucherDto {
  const isCash = isCashMethod(row.paymentMethod);
  const visible = !!row.lineSource && sources.includes(row.lineSource);
  return {
    id: row.id,
    code: row.code,
    date: row.date,
    amount: row.amount,
    voucherAmount: row.voucherAmount,
    isCash,
    otherDebts: row.otherDebts,
    statement:
      row.lineId && visible
        ? {
            id: row.lineId,
            code: row.lineCode ?? '',
            date: row.lineDate,
            source: row.lineSource!,
          }
        : null,
    statementHidden: !!row.lineId && !visible,
    needsStatement: !row.lineId && !isCash,
    invoices: invoices
      .filter((i) => i.lineId === row.lineId)
      .map(({ id, code, amount, inCase }) => ({ id, code, amount, inCase })),
  };
}

const toOtherVoucher = (
  row: OtherVoucherRow,
  sources: string[],
  invoices: LineInvoiceRow[],
): SettlementOtherVoucherDto => ({
  ...toVoucher(row, sources, invoices),
  voucherType: row.voucherType,
  status: row.status,
  payerType: row.payerType,
  partnerName: row.partnerName,
  content: row.content,
  otherAmount: row.otherAmount,
  otherNote: row.otherNote,
});

/** Tình trạng tiền, sao kê, hóa đơn của từng khoản trong phiếu dịch vụ, và dòng sao kê chọn được. */
@Injectable()
export class CaseSettlementQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
    private readonly invoices: DebtInvoicesQueryService,
    private readonly statements: GarageManagementCandidatesService,
    private readonly access: CaseSettlementAccessService,
  ) {}

  async forCase(
    caller: SettlementCaller,
    caseId: string,
  ): Promise<CaseSettlementDto> {
    const { manager } = this.dataSource;
    const base = await this.invoices.forCase(caller, caseId);
    const [view, debts, allVouchers, allOthers] = await Promise.all([
      this.access.view(caller.userId),
      manager.query<CaseDebtRow[]>(CASE_DEBTS_SQL, [caseId]),
      manager.query<DebtVoucherRow[]>(CASE_SETTLEMENT_VOUCHERS_SQL, [caseId]),
      manager.query<OtherVoucherRow[]>(CASE_OTHER_VOUCHERS_SQL, [caseId]),
    ]);
    const vouchers = view.vouchers ? allVouchers : [];
    const others = view.vouchers ? allOthers : [];
    const lineIds = [
      ...new Set([...vouchers, ...others].flatMap((v) => v.lineId ?? [])),
    ];
    const lineInvoices =
      view.invoices && lineIds.length
        ? await manager.query<LineInvoiceRow[]>(CASE_LINE_INVOICES_SQL, [
            lineIds,
            caseId,
          ])
        : [];
    const byId = new Map(debts.map((d) => [d.id, d]));
    const unnetted =
      view.vouchers && view.invoices
        ? await this.unnettedDebts(debts.map((d) => d.id))
        : new Map<string, unknown>();
    const lines = base.lines.map((line) => {
      const debt = byId.get(line.debtId)!;
      const kind = debtInvoiceKind(debt);
      const outstanding = Math.max(
        0,
        minus(line.originalAmount, line.settledAmount),
      );
      const own = vouchers
        .filter((v) => v.debtId === line.debtId)
        .map((v) => toVoucher(v, view.sources, lineInvoices));
      const waiting = base.suggestions.filter((s) => s.debtId === line.debtId);
      return {
        debtId: line.debtId,
        direction: line.direction,
        kind,
        partyType: line.partyType,
        partyName: line.partyName,
        originalAmount: line.originalAmount,
        settledAmount: line.settledAmount,
        outstanding,
        vouchers: own,
        invoiceStatus: line.status,
        invoicedAmount: line.invoicedAmount,
        missingInvoice: line.missingAmount,
        reviewReasons: line.reviewReasons,
        invoices: view.invoices ? line.allocations : [],
        waitingInvoices: view.invoices ? waiting : [],
        crossStatements: view.invoices ? line.crossStatements : [],
        ...settlementTodo({
          kind,
          active: debt.active,
          outstanding,
          vouchers: own,
          needsInvoice: view.invoices && needsInvoice(line, waiting.length > 0),
          needsNetting: unnetted.has(line.debtId),
        }),
      };
    });
    return {
      caseId,
      lines,
      needsOutInvoice: base.needsOutInvoice,
      otherVouchers: others.map((v) =>
        toOtherVoucher(v, view.sources, lineInvoices),
      ),
      reference: lines.some((l) => l.direction === 'RECEIVABLE')
        ? null
        : await this.reference(caller, caseId, view.invoices),
      canViewInvoices: view.invoices,
      permissions: view.permissions,
    };
  }

  /** Số phải thu và hóa đơn ghi trên phiếu, cho phiếu không theo dõi công nợ. */
  private async reference(
    caller: SettlementCaller,
    caseId: string,
    canViewInvoices: boolean,
  ): Promise<SettlementReferenceDto> {
    const { manager } = this.dataSource;
    const owner = await this.cases.findOwned(manager, caller.branchId, caseId);
    const amount = (value: string | null) =>
      value === null ? null : Number(value);
    return {
      customer: amount(owner.customerReceivableAmount),
      insurer: amount(owner.insurerReceivableAmount),
      issuesInvoice: caseIssuesInvoice(owner),
      invoices: canViewInvoices
        ? await manager.query<SettlementReferenceDto['invoices']>(
            CASE_OUT_INVOICES_SQL,
            [caseId],
          )
        : [],
    };
  }

  /** Khoản còn cấn thêm được sao kê với hóa đơn. Dòng tiền hoặc hóa đơn đã hết chỗ thì không tính là thiếu. */
  private async unnettedDebts(debtIds: string[]) {
    const { manager } = this.dataSource;
    if (!debtIds.length) return new Map<string, unknown>();
    const state = await readSettlementState(manager, debtIds);
    const [lines, invoices] = await Promise.all([
      readSettlementLines(
        manager,
        state.cash.map((c) => c.lineId),
      ),
      readInvoiceRoom(
        manager,
        state.invoices.map((i) => i.invoiceId),
      ),
    ]);
    return planNettingByDebt(state, debtIds, roomOf(lines, invoices));
  }

  /** Phiếu đã có thì xếp theo phiếu đó; lập phiếu mới thì xếp theo số còn nợ và dòng nào còn tiền cũng chọn được. */
  async statementCandidates(
    caller: SettlementCaller,
    debtId: string,
    query: QuerySettlementStatementsDto,
  ): Promise<SettlementStatementsDto> {
    const { manager } = this.dataSource;
    const debt = await readSettlementDebt(manager, debtId);
    if (!debt) {
      throw new NotFoundException('Không tìm thấy khoản nợ của phiếu dịch vụ');
    }
    await this.cases.findOwned(manager, caller.branchId, debt.caseId);
    const { voucherId, ...paging } = query;
    const found: GarageManagementCandidatesResponse = voucherId
      ? await this.statements.candidates(
          caller.userId,
          caller.branchId,
          voucherId,
          paging,
        )
      : await this.statements.draftCandidates(caller.userId, caller.branchId, {
          ...paging,
          voucherType: debt.direction === 'RECEIVABLE' ? 'RECEIPT' : 'PAYMENT',
          amount: Math.max(0, debt.outstanding),
          licensePlate: debt.licensePlate ?? undefined,
        });
    const checks = new Map(
      (
        await readStatements(
          manager,
          found.items.map((i) => i.id),
          voucherId ?? null,
        )
      ).map((s) => [s.id, statementBlockedReason(s)]),
    );
    // Số cần khớp: tiền của phiếu đã có, hoặc số còn nợ khi lập phiếu mới.
    const needed = voucherId
      ? await readVoucherAmount(manager, voucherId)
      : debt.outstanding;
    return {
      pagination: found.pagination,
      items: found.items.map((item) => {
        const blockedReason = checks.get(item.id) ?? null;
        const fits = Math.abs(item.remainingAmount - needed) < MATCH_EPSILON;
        const usable = voucherId
          ? item.selectable
          : item.remainingAmount > MATCH_EPSILON;
        return {
          ...item,
          isMatch: fits && usable && !blockedReason,
          selectable: usable && !blockedReason,
          blockedReason,
        };
      }),
    };
  }
}

/** Phiếu không xuất hóa đơn thì không đòi, trừ khi đã có hóa đơn gắn sẵn chờ cấn. */
function needsInvoice(line: DebtInvoiceLineDto, hasWaiting: boolean): boolean {
  if (!line.canAllocate || line.missingAmount <= AMOUNT_TOLERANCE) return false;
  return line.status !== 'NOT_ISSUED' || hasWaiting;
}
