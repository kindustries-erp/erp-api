import { createHash } from 'crypto';

import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  AbstractFlow,
  type FlowCommandMeta,
  type FlowContext,
  type FlowOutcome,
  FlowRejectedException,
  type FlowResult,
  issue,
} from '@/v2/core/flows/base';

import type {
  NetoffAllocationRecord,
  NetoffCommand,
  NetoffFlowEvent,
  NetoffIssueCode,
  NetoffLedgerPort,
  NetoffLine,
  NetoffOptions,
  NetoffPair,
  NetoffResultData,
  NetoffSource,
  NetoffSourcePort,
  NetoffTarget,
  NetoffTargetPort,
} from '../contracts/netoff-flow-core.contract';
import {
  evaluateNetoff,
  toSourceRef,
  toTargetRef,
} from '../engines/netoff-validation.engine';

/** Trần một lần cấn tay. */
export const MAX_NETOFF_LINES = 500;
/** Trần một lô file đối chiếu: file 5000 dòng, mỗi ô sửa gồm dòng đảo và dòng mới. */
export const MAX_NETOFF_BATCH_LINES = 10_000;

export type NetoffContext = FlowContext<NetoffFlowEvent>;

/** Khóa dòng ghép thêm hai uuid và cột khóa của sổ là varchar(160). */
const MAX_PLAIN_KEY = 80;

function lineKeys(idempotencyKey: string, lines: NetoffLine[]): string[] {
  const prefix =
    idempotencyKey.length > MAX_PLAIN_KEY
      ? createHash('sha256').update(idempotencyKey).digest('hex')
      : idempotencyKey;
  return lines.map((l) => `${prefix}|${l.sourceId}|${l.targetId}`);
}

const unique = (ids: string[]) => [...new Set(ids)].sort();

const fail = (code: NetoffIssueCode, message: string) =>
  new FlowRejectedException([issue(code, message)]);

/**
 * Khung điều phối cấn trừ. Một lệnh chạy trong MỘT transaction theo đúng thứ tự:
 * khóa nguồn → khóa đích → đảo → kiểm → ghi. Chống ghi trùng, chạy thử và phát sự kiện sau commit
 * do `AbstractFlow` lo; chạy thử dừng trước bước ghi phân bổ mới nên `created` rỗng.
 * Không có @Injectable: module con kế thừa và khai các cổng bằng Clean DI constructor.
 */
export abstract class AbstractNetoffFlowService extends AbstractFlow<NetoffFlowEvent> {
  protected abstract readonly source: NetoffSourcePort;
  /** Thứ tự khai là thứ tự khóa giữa các loại đích. */
  protected abstract readonly targets: NetoffTargetPort[];
  protected abstract readonly ledger: NetoffLedgerPort;

  /** Đảo `reversalIds` rồi cấn `lines`; lỗi nào cũng không ghi gì. */
  apply(
    command: NetoffCommand,
    meta: FlowCommandMeta,
    options: NetoffOptions = {},
  ): Promise<FlowResult<NetoffResultData>> {
    return this.run(
      { operation: 'netoff.apply', meta, payload: command },
      (context) => this.step(context, command, meta, options),
    );
  }

  /** Chỉ đảo: thêm dòng đảo vào sổ, không xóa dòng cũ. */
  reverse(
    reversalIds: string[],
    meta: FlowCommandMeta,
  ): Promise<FlowResult<NetoffResultData>> {
    const command = { lines: [], reversalIds };
    return this.run(
      { operation: 'netoff.reverse', meta, payload: { reversalIds } },
      (context) => this.step(context, command, meta),
    );
  }

  /**
   * Cấn trong transaction của lệnh lớn hơn (vd. áp file đối chiếu). Lệnh ngoài giữ khóa
   * idempotency; `meta.idempotencyKey` ở đây chỉ để dựng khóa dòng trong sổ.
   */
  applyWithin(
    context: NetoffContext,
    command: NetoffCommand,
    meta: Omit<FlowCommandMeta, 'dryRun'>,
    options: NetoffOptions = {},
  ): Promise<FlowOutcome<NetoffResultData>> {
    return this.runWithin(context, (inner) =>
      this.step(inner, command, meta, options),
    );
  }

  private async step(
    context: NetoffContext,
    command: NetoffCommand,
    meta: Omit<FlowCommandMeta, 'dryRun'>,
    options: NetoffOptions = {},
  ): Promise<FlowOutcome<NetoffResultData>> {
    const { manager, dryRun } = context;
    const { lines } = command;
    const reversalIds = unique(command.reversalIds);
    this.assertCommand(lines, reversalIds, options);
    const keys = dryRun ? [] : this.ledgerKeys(lines, meta);

    const planned = reversalIds.length
      ? await this.ledger.findByIds(manager, reversalIds)
      : [];
    if (planned.length !== reversalIds.length) {
      throw new NotFoundException('Không tìm thấy phân bổ cần đảo');
    }
    const pairs: NetoffPair[] = [...lines, ...planned];
    const locked = await this.lockAll(manager, pairs);

    if (keys.length && (await this.ledger.findByKeys(manager, keys)).length) {
      throw new ConflictException(
        'Idempotency-Key đã dùng cho một lệnh cấn trừ khác',
      );
    }

    const reversed = await this.reverseRows(manager, reversalIds, meta);
    const { issues, balances } = evaluateNetoff({
      sourceType: this.source.sourceType,
      lines,
      reversed,
      ...locked,
      rules: new Map(this.targets.map((t) => [t.targetType, t])),
      ...(await this.usedAmounts(manager, pairs)),
    });
    const data: NetoffResultData = { created: [], reversedIds: reversalIds };
    context.issues.push(...issues);
    if (dryRun || issues.length) return { data, balances };

    const created = lines.length
      ? await this.ledger.apply(
          manager,
          lines.map((line, index) => ({
            ...line,
            sourceType: this.source.sourceType,
            pool: this.port(line.targetType).pool,
            idempotencyKey: keys[index],
            note: line.note ?? meta.note,
            actorId: meta.actorId,
            batchId: options.batchId ?? null,
          })),
        )
      : [];
    data.created = created.map((row) => ({
      id: row.id,
      source: toSourceRef(row.sourceType, locked.sources.get(row.sourceId)!),
      target: toTargetRef(
        row.targetType,
        locked.targets.get(row.targetType)!.get(row.targetId)!,
      ),
      amount: row.amount,
    }));
    reversed.forEach((r) =>
      context.emit(this.event('NETOFF_REVERSED', r, meta.actorId)),
    );
    created.forEach((r) =>
      context.emit(this.event('NETOFF_ALLOCATED', r, meta.actorId)),
    );
    return { data, balances };
  }

  private assertCommand(
    lines: NetoffLine[],
    reversalIds: string[],
    options: NetoffOptions,
  ): void {
    if (!lines.length && !reversalIds.length) {
      throw fail('NO_LINES', 'Chưa có dòng cấn trừ nào');
    }
    const max = options.maxLines ?? MAX_NETOFF_LINES;
    if (lines.length + reversalIds.length > max) {
      throw fail('TOO_MANY_LINES', `Tối đa ${max} dòng mỗi lần cấn trừ`);
    }
    lines.forEach((l) => this.port(l.targetType));
  }

  private ledgerKeys(
    lines: NetoffLine[],
    meta: Pick<FlowCommandMeta, 'idempotencyKey'>,
  ): string[] {
    if (!lines.length) return [];
    if (!meta.idempotencyKey) {
      throw fail('MISSING_KEY', 'Thiếu Idempotency-Key');
    }
    return lineKeys(meta.idempotencyKey, lines);
  }

  private port(targetType: string): NetoffTargetPort {
    const port = this.targets.find((t) => t.targetType === targetType);
    if (!port) {
      throw fail(
        'UNSUPPORTED_TARGET',
        `Chưa hỗ trợ cấn trừ loại chứng từ ${targetType}`,
      );
    }
    return port;
  }

  private async lockAll(manager: EntityManager, pairs: NetoffPair[]) {
    const sourceIds = unique(pairs.map((p) => p.sourceId));
    const rows = await this.source.lock(manager, sourceIds);
    const sources = new Map<string, NetoffSource>(rows.map((r) => [r.id, r]));
    if (sourceIds.some((id) => !sources.has(id))) {
      throw new NotFoundException(
        this.source.notFoundMessage ?? 'Không tìm thấy dòng tiền',
      );
    }
    const targets = new Map<string, Map<string, NetoffTarget>>();
    for (const [port, ids] of this.targetIds(pairs)) {
      const found = new Map(
        (await port.lock(manager, ids)).map((t) => [t.id, t]),
      );
      if (ids.some((id) => !found.has(id))) {
        throw new NotFoundException('Không tìm thấy chứng từ cần cấn trừ');
      }
      targets.set(port.targetType, found);
    }
    return { sources, targets };
  }

  /** Số đã cấn của mọi chứng từ trong lệnh, đọc sau khi đảo. */
  private async usedAmounts(manager: EntityManager, pairs: NetoffPair[]) {
    const usedBySource = await this.ledger.usedBySource(
      manager,
      this.source.sourceType,
      unique(pairs.map((p) => p.sourceId)),
    );
    const usedByTarget = new Map<string, number>();
    for (const [{ targetType }, ids] of this.targetIds(pairs)) {
      const used = await this.ledger.usedByTarget(manager, targetType, ids);
      used.forEach((amount, id) =>
        usedByTarget.set(`${targetType}|${id}`, amount),
      );
    }
    return { usedBySource, usedByTarget };
  }

  /** Id đích theo từng loại, đúng thứ tự khóa. */
  private targetIds(pairs: NetoffPair[]): [NetoffTargetPort, string[]][] {
    const types = new Set(pairs.map((p) => p.targetType));
    types.forEach((type) => this.port(type));
    return this.targets
      .filter((port) => types.has(port.targetType))
      .map((port) => [
        port,
        unique(
          pairs
            .filter((p) => p.targetType === port.targetType)
            .map((p) => p.targetId),
        ),
      ]);
  }

  /** Đọc lại sau khi khóa: dòng đã đảo (bởi người khác hoặc dữ liệu cũ) thì dừng. */
  private async reverseRows(
    manager: EntityManager,
    ids: string[],
    meta: Pick<FlowCommandMeta, 'actorId' | 'note'>,
  ): Promise<NetoffAllocationRecord[]> {
    if (!ids.length) return [];
    const rows = await this.ledger.findByIds(manager, ids);
    if (rows.some((r) => r.reversedAt || r.reversalOfId)) {
      throw new ConflictException(
        'Số liệu cấn trừ đã thay đổi, vui lòng tải lại',
      );
    }
    await this.ledger.reverse(manager, ids, {
      actorId: meta.actorId,
      note: meta.note,
    });
    return rows;
  }

  private event(
    type: NetoffFlowEvent['type'],
    row: NetoffAllocationRecord,
    actorId: string | null,
  ): NetoffFlowEvent {
    const { sourceType, sourceId, targetType, targetId, amount } = row;
    return {
      type,
      documentType: sourceType,
      documentId: sourceId,
      actorId,
      payload: { targetType, targetId, amount },
    };
  }
}
