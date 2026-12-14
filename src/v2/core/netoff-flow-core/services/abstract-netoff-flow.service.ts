import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import type {
  NetoffAllocationRecord,
  NetoffBridgePort,
  NetoffCommand,
  NetoffFlowEvent,
  NetoffFlowEventPort,
  NetoffLedgerPort,
  NetoffLine,
  NetoffMeta,
  NetoffOutcome,
  NetoffPair,
  NetoffSource,
  NetoffSourcePort,
  NetoffTarget,
  NetoffTargetPort,
} from '../contracts/netoff-flow-core.contract';
import { evaluateNetoff, toCents } from '../engines/netoff-validation.engine';

/** Trần một lần cấn tay. */
export const MAX_NETOFF_LINES = 500;
/** Trần một lô file đối chiếu: file 5000 dòng, mỗi ô sửa gồm dòng đảo và dòng mới. */
export const MAX_NETOFF_BATCH_LINES = 10_000;

export type NetoffEmit = (event: NetoffFlowEvent) => void;

const lineKey = (idempotencyKey: string, line: NetoffLine) =>
  `${idempotencyKey}|${line.sourceId}|${line.targetId}`;
const unique = (ids: string[]) => [...new Set(ids)].sort();
const pairKey = (p: NetoffPair) =>
  `${p.sourceId}|${p.targetType}|${p.targetId}`;

/** Ném ra để rollback một lần xem trước mà vẫn giữ kết quả. */
class PreviewRollback extends Error {
  constructor(readonly outcome: NetoffOutcome) {
    super('netoff preview rollback');
  }
}

/**
 * Khung điều phối cấn trừ. Một lệnh chạy trong MỘT transaction theo đúng thứ tự:
 * khóa nguồn → khóa đích (cả đích dữ liệu cũ đang gắn) → kéo dữ liệu cũ → đảo → kiểm → ghi →
 * soi sang dữ liệu cũ. Sự kiện chỉ phát sau commit.
 * Không có @Injectable: module con kế thừa và khai các cổng bằng Clean DI constructor.
 */
export abstract class AbstractNetoffFlowService {
  protected readonly logger = new Logger(this.constructor.name);
  protected abstract readonly dataSource: DataSource;
  protected abstract readonly events: NetoffFlowEventPort;
  protected abstract readonly source: NetoffSourcePort;
  /** Thứ tự khai là thứ tự khóa giữa các loại đích. */
  protected abstract readonly targets: NetoffTargetPort[];
  protected abstract readonly ledger: NetoffLedgerPort;
  protected abstract readonly bridge: NetoffBridgePort | null;

  /** Ghi thật: đảo và phân bổ trong một transaction; lỗi nào cũng không ghi gì. */
  execute(command: NetoffCommand, meta: NetoffMeta): Promise<NetoffOutcome> {
    return this.runInTransaction((manager, emit) =>
      this.executeWithin(manager, emit, command, meta),
    );
  }

  /** Xem trước: chạy đúng đường ghi rồi rollback; trả lỗi thay vì ném. */
  async preview(
    command: NetoffCommand,
    limits: Pick<NetoffMeta, 'maxLines'> = {},
  ): Promise<NetoffOutcome> {
    try {
      await this.dataSource.transaction(async (manager) => {
        throw new PreviewRollback(
          await this.executeWithin(
            manager,
            () => undefined,
            command,
            { ...limits, actorId: null },
            true,
          ),
        );
      });
    } catch (error) {
      if (error instanceof PreviewRollback) return error.outcome;
      throw error;
    }
    throw new Error('Xem trước cấn trừ không trả kết quả');
  }

  /** Kéo dữ liệu cũ của các nguồn vào sổ (dùng trước khi đọc). Trả số cặp đã chỉnh. */
  refresh(sourceIds: string[]): Promise<number> {
    if (!this.bridge || !sourceIds.length) return Promise.resolve(0);
    return this.dataSource.transaction((manager) =>
      this.refreshWithin(manager, sourceIds),
    );
  }

  /** Khóa nguồn và đồng bộ dữ liệu cũ trong transaction của người gọi, trước khi họ đọc số dư. */
  async refreshWithin(
    manager: EntityManager,
    sourceIds: string[],
  ): Promise<number> {
    if (!sourceIds.length) return 0;
    const locked = await this.lockAll(manager, unique(sourceIds), []);
    return locked.legacySynced;
  }

  /** Dùng khi lệnh cấn trừ nằm trong transaction lớn hơn (vd. áp file đối chiếu). */
  async executeWithin(
    manager: EntityManager,
    emit: NetoffEmit,
    command: NetoffCommand,
    meta: NetoffMeta,
    dryRun = false,
  ): Promise<NetoffOutcome> {
    const { lines } = command;
    const reversalIds = unique(command.reversalIds);
    this.assertCommand(lines, reversalIds, meta, dryRun);

    const planned = reversalIds.length
      ? await this.ledger.findByIds(manager, reversalIds)
      : [];
    if (planned.length !== reversalIds.length) {
      throw new NotFoundException('Không tìm thấy phân bổ cần đảo');
    }
    const locked = await this.lockAll(
      manager,
      unique([...lines, ...planned].map((l) => l.sourceId)),
      [...lines, ...planned],
    );

    const keys = dryRun
      ? []
      : lines.map((l) => lineKey(meta.idempotencyKey!, l));
    if (keys.length) {
      const done = await this.ledger.findByKeys(manager, keys);
      if (done.length) {
        return this.replay(done, lines, keys, locked.legacySynced);
      }
    }

    const reversals = await this.reverseRows(manager, reversalIds, meta);

    const usedBySource = await this.ledger.usedBySource(
      manager,
      this.source.sourceType,
      unique(lines.map((l) => l.sourceId)),
    );
    const usedByTarget = new Map<string, number>();
    for (const port of this.targets) {
      const ids = unique(
        lines
          .filter((l) => l.targetType === port.targetType)
          .map((l) => l.targetId),
      );
      if (!ids.length) continue;
      const used = await this.ledger.usedByTarget(
        manager,
        port.targetType,
        ids,
      );
      used.forEach((amount, id) =>
        usedByTarget.set(`${port.targetType}|${id}`, amount),
      );
    }
    const evaluation = evaluateNetoff({
      lines,
      sources: locked.sources,
      targets: locked.targets,
      rules: new Map(this.targets.map((t) => [t.targetType, t])),
      usedBySource,
      usedByTarget,
    });
    const outcome: NetoffOutcome = {
      ...evaluation,
      created: [],
      reversedIds: reversalIds,
      replayed: false,
      legacySynced: locked.legacySynced,
    };
    if (dryRun) return outcome;
    if (evaluation.errors.length) {
      throw new BadRequestException({
        message: evaluation.errors.map((e) => e.message).join('; '),
        errors: evaluation.errors,
      });
    }

    if (lines.length) {
      outcome.created = await this.ledger.apply(
        manager,
        lines.map((line) => ({
          ...line,
          sourceType: this.source.sourceType,
          pool: this.port(line.targetType).pool,
          idempotencyKey: lineKey(meta.idempotencyKey!, line),
          note: line.note ?? meta.note ?? null,
          actorId: meta.actorId,
          batchId: meta.batchId ?? null,
        })),
      );
    }
    const touched = new Map(
      [...reversals, ...outcome.created].map((r) => [pairKey(r), r]),
    );
    await this.bridge?.mirror(manager, [...touched.values()]);
    reversals.forEach((r) => emit(this.event('NETOFF_REVERSED', r, meta)));
    outcome.created.forEach((r) =>
      emit(this.event('NETOFF_ALLOCATED', r, meta)),
    );
    return outcome;
  }

  /** Chạy `work` trong một transaction; `emit` chỉ gom, phát sau commit. */
  async runInTransaction<T>(
    work: (manager: EntityManager, emit: NetoffEmit) => Promise<T>,
  ): Promise<T> {
    const pending: NetoffFlowEvent[] = [];
    const result = await this.dataSource.transaction((manager) =>
      work(manager, (event) => {
        pending.push(event);
      }),
    );
    await this.publishAfterCommit(pending);
    return result;
  }

  /** Lỗi phát chỉ ghi log, không làm hỏng kết quả đã commit. */
  protected async publishAfterCommit(events: NetoffFlowEvent[]): Promise<void> {
    if (!events.length) return;
    try {
      await this.events.publish(events);
    } catch (error) {
      this.logger.warn(
        `Việc sau cấn trừ bị lỗi: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private assertCommand(
    lines: NetoffLine[],
    reversalIds: string[],
    meta: NetoffMeta,
    dryRun: boolean,
  ): void {
    if (!lines.length && !reversalIds.length) {
      throw new BadRequestException('Chưa có dòng cấn trừ nào');
    }
    const max = meta.maxLines ?? MAX_NETOFF_LINES;
    if (lines.length + reversalIds.length > max) {
      throw new BadRequestException(`Tối đa ${max} dòng mỗi lần cấn trừ`);
    }
    if (!dryRun && lines.length && !meta.idempotencyKey) {
      throw new BadRequestException('Thiếu Idempotency-Key');
    }
    lines.forEach((l) => this.port(l.targetType));
  }

  private port(targetType: string): NetoffTargetPort {
    const port = this.targets.find((t) => t.targetType === targetType);
    if (!port) {
      throw new BadRequestException(
        `Chưa hỗ trợ cấn trừ loại chứng từ ${targetType}`,
      );
    }
    return port;
  }

  private async lockAll(
    manager: EntityManager,
    sourceIds: string[],
    requested: NetoffPair[],
  ) {
    const rows = await this.source.lock(manager, sourceIds);
    const sources = new Map<string, NetoffSource>(rows.map((r) => [r.id, r]));
    if (sourceIds.some((id) => !sources.has(id))) {
      throw new NotFoundException('Không tìm thấy dòng tiền');
    }
    const related = this.bridge
      ? await this.bridge.relatedTargetIds(manager, sourceIds)
      : new Map<string, string[]>();
    const targets = new Map<string, Map<string, NetoffTarget>>();
    const targetIds = new Map<string, string[]>();
    for (const port of this.targets) {
      const wanted = requested
        .filter((r) => r.targetType === port.targetType)
        .map((r) => r.targetId);
      const ids = unique([...wanted, ...(related.get(port.targetType) ?? [])]);
      if (!ids.length) continue;
      const found = new Map(
        (await port.lock(manager, ids)).map((t) => [t.id, t]),
      );
      if (wanted.some((id) => !found.has(id))) {
        throw new NotFoundException('Không tìm thấy chứng từ cần cấn trừ');
      }
      targets.set(port.targetType, found);
      targetIds.set(port.targetType, ids);
    }
    const legacySynced = this.bridge
      ? await this.bridge.syncBeforeWrite(manager, { sourceIds, targetIds })
      : 0;
    return { sources, targets, legacySynced };
  }

  private replay(
    done: NetoffAllocationRecord[],
    lines: NetoffLine[],
    keys: string[],
    legacySynced: number,
  ): NetoffOutcome {
    const byKey = new Map(done.map((r) => [r.idempotencyKey, r]));
    const same = lines.every(
      (line, i) =>
        toCents(byKey.get(keys[i])?.amount ?? -1) === toCents(line.amount),
    );
    if (!same) {
      throw new ConflictException(
        'Idempotency-Key đã dùng cho một lệnh cấn trừ khác',
      );
    }
    return {
      errors: [],
      sources: [],
      targets: [],
      created: done,
      reversedIds: [],
      replayed: true,
      legacySynced,
    };
  }

  /** Đọc lại sau khi khóa: dòng đã đảo (bởi người khác hoặc dữ liệu cũ) thì dừng. */
  private async reverseRows(
    manager: EntityManager,
    ids: string[],
    meta: NetoffMeta,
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
      reason: meta.reason ?? null,
    });
    return rows;
  }

  private event(
    type: NetoffFlowEvent['type'],
    row: NetoffAllocationRecord,
    meta: NetoffMeta,
  ): NetoffFlowEvent {
    return {
      type,
      documentType: row.sourceType,
      documentId: row.sourceId,
      actorId: meta.actorId,
      payload: {
        targetType: row.targetType,
        targetId: row.targetId,
        amount: row.amount,
      },
    };
  }
}
