import { randomUUID } from 'crypto';

import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  type FlowCommandMeta,
  type FlowContext,
  issue,
} from '@/v2/core/flows/base';
import {
  MAX_NETOFF_BATCH_LINES,
  type NetoffFlowEvent,
} from '@/v2/core/flows/netoff';
import type {
  StatementNettingPort,
  StatementNettingScope,
} from '@/v2/modules/cashflow-garage/ports/statement-netting.port';
import { INVOICE_TARGET_TYPE } from '@/v2/modules/netoff-flow-finance/adapters/invoice-netoff-target.adapter';
import { NetoffAfterCommitService } from '@/v2/modules/netoff-flow-finance/services/netoff-after-commit.service';
import { NetoffFlowCommandService } from '@/v2/modules/netoff-flow-finance/services/netoff-flow-command.service';

import {
  type InvoiceRoom,
  type LineRoom,
  lockSettlementLines,
  readCaseDebtIds,
  readInvoiceRoom,
  readSettlementState,
  roomOf,
  type SettlementState,
} from '../helpers/settlement-state.reader';
import {
  type NettingPair,
  planResync,
  touchedDebts,
} from '../rules/statement-invoice.rules';
import {
  CaseSettlementAccessService,
  type SettlementCaller,
} from './case-settlement-access.service';
import { SettlementLockService } from './settlement-lock.service';

/** Một phần cấn, kèm mã chứng từ để báo cho người dùng. */
export interface NamedNetting {
  statementCode: string;
  invoiceCode: string;
  amount: number;
}

export interface NettingChange {
  removed: NamedNetting[];
  added: NamedNetting[];
  /** Còn phần phải cấn nhưng người làm thiếu quyền. */
  skipped: boolean;
}

const NO_CHANGE: NettingChange = { removed: [], added: [], skipped: false };
/** Thay cho mã chứng từ người làm không có quyền xem. */
const HIDDEN_CODE = '•••';

export const NETTING_SKIPPED_MESSAGE =
  'Bạn chưa có quyền cấn sao kê với hóa đơn, phần này để người có quyền làm sau';

const unique = (ids: (string | null | undefined)[]) => [
  ...new Set(ids.filter((id): id is string => !!id)),
];

/**
 * Giữ phần sao kê cấn hóa đơn khớp với tiền và hóa đơn của từng khoản nợ, cho mọi lệnh thu chi garage. Chụp tình
 * trạng trước thân lệnh (hủy phiếu rồi thì không còn biết phần cấn là của ai), so với sau, ghi phần chênh một lần
 * qua sổ cấn trừ. Thứ tự khóa: xem `lockCases`.
 *
 * Quyền: gỡ thì phần cấn đi theo chứng từ, không đòi thêm quyền; cấn thêm cần quyền sửa nguồn sao kê, thiếu thì
 * lệnh vẫn lưu và báo `skipped`.
 */
@Injectable()
export class StatementNettingService implements StatementNettingPort {
  constructor(
    private readonly access: CaseSettlementAccessService,
    private readonly locks: SettlementLockService,
    private readonly netoff: NetoffFlowCommandService,
    private readonly afterCommit: NetoffAfterCommitService,
  ) {}

  async around<T>(
    context: FlowContext<NetoffFlowEvent>,
    meta: FlowCommandMeta,
    scope: StatementNettingScope,
    work: () => Promise<T>,
  ): Promise<T> {
    const caller = {
      userId: meta.actorId ?? '',
      branchId: undefined,
      strictBranchId: scope.strictBranchId,
    };
    const { result, change } = await this.track(
      context,
      caller,
      meta,
      scope,
      work,
    );
    const warn = (code: string, message: string) =>
      context.issues.push(issue(code, message, { severity: 'warning' }));
    for (const p of change.removed)
      warn('NETTING_RELEASED', `Gỡ phần cấn ${describe(p)}`);
    for (const p of change.added) warn('NETTING_ADDED', `Cấn ${describe(p)}`);
    if (change.skipped) warn('NETTING_SKIPPED', NETTING_SKIPPED_MESSAGE);
    return result;
  }

  publish(events: NetoffFlowEvent[]): Promise<void> {
    return this.afterCommit.publish(events);
  }

  /** Như `around` nhưng trả phần đã gỡ, đã cấn thay vì ghi vào `issues`. `settleIds`: khoản luôn phải bù đủ. */
  async track<T>(
    context: FlowContext<NetoffFlowEvent>,
    caller: SettlementCaller,
    meta: FlowCommandMeta,
    scope: StatementNettingScope,
    work: () => Promise<T>,
    settleIds: string[] = [],
  ): Promise<{ result: T; change: NettingChange }> {
    const { manager } = context;
    const caseIds = await this.locks.lockScope(manager, scope);
    const before = await this.read(manager, caseIds, scope);
    const lineIds = [
      ...before.state.cash.map((c) => c.lineId),
      ...(scope.lineIds ?? []),
    ];
    await lockSettlementLines(manager, unique(lineIds));
    const result = await work();
    if (context.issues.some((i) => i.severity === 'error')) {
      return { result, change: NO_CHANGE };
    }
    const after = await this.read(manager, caseIds, scope);
    const change = await this.resync(context, caller, meta, {
      before: before.state,
      after: after.state,
      debtIds: unique([...before.debtIds, ...after.debtIds]),
      planned: context.dryRun ? (scope.plannedInvoices ?? []) : [],
      settleIds,
    });
    return { result, change };
  }

  private async read(
    manager: EntityManager,
    caseIds: string[],
    scope: StatementNettingScope,
  ): Promise<{ debtIds: string[]; state: SettlementState }> {
    const debtIds = unique([
      ...(await readCaseDebtIds(manager, caseIds)),
      ...(scope.debtIds ?? []),
    ]);
    const state = debtIds.length
      ? await readSettlementState(manager, debtIds, {
          invoiceIds: scope.plannedInvoices?.map((i) => i.invoiceId),
        })
      : { cash: [], invoices: [], rows: [] };
    return { debtIds, state };
  }

  private async resync(
    context: FlowContext<NetoffFlowEvent>,
    caller: SettlementCaller,
    meta: FlowCommandMeta,
    input: {
      before: SettlementState;
      after: SettlementState;
      debtIds: string[];
      planned: { debtId: string; invoiceId: string; amount: number }[];
      settleIds: string[];
    },
  ): Promise<NettingChange> {
    const { manager } = context;
    const { before, planned } = input;
    const after: SettlementState = {
      ...input.after,
      invoices: [
        ...input.after.invoices,
        ...planned.map((p) => ({ ...p, allocationId: '', date: null })),
      ],
    };
    const debtIds = unique([
      ...touchedDebts(before, after, input.debtIds),
      ...input.settleIds,
    ]);
    if (!debtIds.length) return NO_CHANGE;
    const states = [before, after];
    const lines = await lockSettlementLines(
      manager,
      states.flatMap((s) => s.cash.map((c) => c.lineId)),
    );
    const invoices = await readInvoiceRoom(
      manager,
      states.flatMap((s) => s.invoices.map((i) => i.invoiceId)),
    );
    // Hóa đơn sắp cấn chưa có trong sổ nên chưa có ngày: cần ngày để chọn hóa đơn cũ trước.
    after.invoices.forEach((i) => {
      i.date ??= invoices.find((r) => r.id === i.invoiceId)?.date ?? null;
    });
    const plan = planResync(before, after, debtIds, roomOf(lines, invoices));
    const added = await this.allowed(caller, meta, plan.added);
    const command = {
      reversalIds: plan.reversalIds,
      lines: merge([...plan.rewrite, ...added]).map((p) => ({
        sourceId: p.lineId,
        targetType: INVOICE_TARGET_TYPE,
        targetId: p.invoiceId,
        amount: p.amount,
      })),
    };
    if (command.reversalIds.length || command.lines.length) {
      await this.netoff.applyWithin(
        context,
        command,
        {
          ...meta,
          idempotencyKey: `statement-netting:${meta.idempotencyKey ?? randomUUID()}`,
        },
        { maxLines: MAX_NETOFF_BATCH_LINES },
      );
    }
    const name = await this.namer(caller, meta, lines, invoices);
    return {
      removed: plan.removed.map(name),
      added: added.map(name),
      skipped: added.length < plan.added.length,
    };
  }

  /** Lệnh nội bộ (không có người làm) thì cấn được hết. */
  private async allowed(
    caller: SettlementCaller,
    { actorId }: FlowCommandMeta,
    pairs: NettingPair[],
  ): Promise<NettingPair[]> {
    if (!pairs.length || !actorId) return pairs;
    const lineIds = unique(pairs.map((p) => p.lineId));
    if (await this.access.canNet(caller, lineIds)) return pairs;
    if (lineIds.length === 1) return [];
    const open = new Set<string>();
    for (const id of lineIds) {
      if (await this.access.canNet(caller, [id])) open.add(id);
    }
    return pairs.filter((p) => open.has(p.lineId));
  }

  /** Người hủy phiếu có thể không xem được sao kê hoặc hóa đơn: chỉ báo số tiền, không lộ mã. */
  private async namer(
    { userId }: SettlementCaller,
    { actorId }: FlowCommandMeta,
    lines: LineRoom[],
    invoices: InvoiceRoom[],
  ): Promise<(pair: NettingPair) => NamedNetting> {
    const view = actorId ? await this.access.view(userId) : null;
    return ({ lineId, invoiceId, amount }) => {
      const line = lines.find((l) => l.id === lineId);
      const invoice = invoices.find((i) => i.id === invoiceId);
      const seeLine =
        !view || (!!line && view.sources.includes(line.sourceType));
      return {
        statementCode: seeLine ? (line?.code ?? lineId) : HIDDEN_CODE,
        invoiceCode:
          !view || view.invoices ? (invoice?.code ?? invoiceId) : HIDDEN_CODE,
        amount,
      };
    };
  }
}

const describe = (p: NamedNetting) =>
  `sao kê ${p.statementCode} với hóa đơn ${p.invoiceCode}: ${p.amount.toLocaleString('vi-VN')} đ`;

/** Mỗi cặp một dòng: khóa dòng của sổ cấn trừ dựng từ cặp. */
function merge(pairs: NettingPair[]): NettingPair[] {
  const out = new Map<string, NettingPair>();
  for (const pair of pairs) {
    const key = `${pair.lineId}|${pair.invoiceId}`;
    const hit = out.get(key);
    out.set(key, {
      ...pair,
      amount: Math.round((pair.amount + (hit?.amount ?? 0)) * 100) / 100,
    });
  }
  return [...out.values()];
}
