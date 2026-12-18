import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import {
  type FlowIdempotencyPort,
  hashRequest,
  type IdempotencyClaim,
} from '@/v2/core/platform/flow-idempotency';
import type { FlowResult } from '../contracts/flow.contract';
import type {
  FlowCommand,
  FlowContext,
  FlowEventPort,
  FlowOutcome,
  FlowWork,
} from '../contracts/flow-runner.contract';
import { FlowRejectedException } from '../errors/flow-rejected.exception';

/** Ném ra để rollback một lần chạy thử mà vẫn giữ kết quả. */
class DryRunRollback extends Error {
  constructor(readonly result: FlowResult<unknown>) {
    super('flow dry run rollback');
  }
}

/**
 * Nền của mọi flow: mỗi lệnh chạy trong MỘT transaction, có chống ghi trùng, chạy thử và phát sự
 * kiện sau commit. Không có @Injectable: module con kế thừa và khai các cổng bằng Clean DI constructor.
 */
export abstract class AbstractFlow<TEvent> {
  protected readonly logger = new Logger(this.constructor.name);
  protected abstract readonly dataSource: DataSource;
  protected abstract readonly events: FlowEventPort<TEvent>;
  protected abstract readonly idempotency: FlowIdempotencyPort;

  /**
   * Chạy một lệnh ghi.
   * - Khóa idempotency đã dùng cho đúng lệnh này: trả kết quả đã lưu với `replayed: true`, không chạy `work`.
   * - Có lỗi trong `issues`: rollback và ném `FlowRejectedException`.
   * - `dryRun`: chạy đúng đường ghi rồi rollback; không giữ khóa, không phát sự kiện, và trả lỗi
   *   trong `issues` thay vì ném để màn xem trước hiện được cả số dư lẫn lỗi.
   */
  protected async run<T>(
    command: FlowCommand,
    work: FlowWork<TEvent, T>,
  ): Promise<FlowResult<T>> {
    const { operation, meta } = command;
    const { dryRun } = meta;
    const claim = this.claimOf(command);
    const pending: TEvent[] = [];
    let result: FlowResult<T>;
    try {
      result = await this.dataSource.transaction(async (manager) => {
        if (claim) {
          const saved = await this.idempotency.claim(manager, claim);
          if (saved) return { ...(saved as FlowResult<T>), replayed: true };
        }
        const context: FlowContext<TEvent> = {
          manager,
          emit: (event) => {
            pending.push(event);
          },
          issues: [],
          dryRun,
        };
        const { data, balances } = await this.runWithin(context, work);
        const fresh: FlowResult<T> = {
          operation,
          dryRun,
          replayed: false,
          data,
          balances: balances ?? [],
          issues: context.issues,
        };
        if (dryRun) throw new DryRunRollback(fresh);
        if (claim) await this.idempotency.save(manager, claim, fresh);
        return fresh;
      });
    } catch (error) {
      if (error instanceof DryRunRollback) {
        return error.result as FlowResult<T>;
      }
      throw error;
    }
    await this.publishAfterCommit(operation, pending);
    return result;
  }

  /**
   * Chạy một bước trong transaction của lệnh bên ngoài (vd. process ghép nhiều flow). Sự kiện và
   * `issues` gom vào lệnh ngoài; có lỗi thì ném ngay để lệnh ngoài rollback, trừ khi đang chạy thử.
   */
  protected async runWithin<T>(
    context: FlowContext<TEvent>,
    work: FlowWork<TEvent, T>,
  ): Promise<FlowOutcome<T>> {
    const outcome = await work(context);
    if (!context.dryRun && context.issues.some((i) => i.severity === 'error')) {
      throw new FlowRejectedException(context.issues);
    }
    return outcome;
  }

  /** Chạy thử hoặc lệnh nội bộ không có khóa thì trả null. */
  private claimOf({
    operation,
    meta,
    payload,
  }: FlowCommand): IdempotencyClaim | null {
    if (meta.dryRun || !meta.idempotencyKey) return null;
    return {
      operation,
      key: meta.idempotencyKey,
      actorId: meta.actorId,
      requestHash: hashRequest({ payload, note: meta.note }),
    };
  }

  /** Lỗi phát chỉ ghi log, không làm hỏng kết quả đã commit. */
  private async publishAfterCommit(
    operation: string,
    events: TEvent[],
  ): Promise<void> {
    if (!events.length) return;
    try {
      await this.events.publish(events);
    } catch (error) {
      this.logger.warn(
        `Không phát được ${events.length} sự kiện của ${operation}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
