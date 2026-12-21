import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type {
  FlowIdempotencyPort,
  IdempotencyClaim,
} from '../contracts/flow-idempotency.contract';

interface SavedRow {
  actor_id: string | null;
  request_hash: string;
  result: unknown;
}

/**
 * Kho khóa trên bảng `idempotency_keys_flow`. Dòng ghi trong transaction của lệnh, nên lệnh
 * rollback thì khóa cũng không còn. Không có trạng thái: module nào có flow thì khai làm provider.
 */
@Injectable()
export class FlowIdempotencyStore implements FlowIdempotencyPort {
  async claim(
    manager: EntityManager,
    claim: IdempotencyClaim,
  ): Promise<unknown> {
    // Khóa trùng đang nằm trong transaction khác thì INSERT chờ transaction đó xong.
    const inserted = await manager.query<unknown[]>(
      `INSERT INTO idempotency_keys_flow (operation, key, actor_id, request_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (operation, key) DO NOTHING
       RETURNING key`,
      [claim.operation, claim.key, claim.actorId, claim.requestHash],
    );
    if (inserted.length) return null;

    const [saved] = await manager.query<SavedRow[]>(
      `SELECT actor_id, request_hash, result
         FROM idempotency_keys_flow
        WHERE operation = $1 AND key = $2`,
      [claim.operation, claim.key],
    );
    if (
      !saved ||
      saved.actor_id !== claim.actorId ||
      saved.request_hash !== claim.requestHash
    ) {
      throw new ConflictException(
        'Idempotency-Key đã dùng cho một lệnh khác, vui lòng tải lại và thử lại',
      );
    }
    return saved.result;
  }

  async save(
    manager: EntityManager,
    claim: IdempotencyClaim,
    result: unknown,
  ): Promise<void> {
    await manager.query(
      `UPDATE idempotency_keys_flow SET result = $3::jsonb
        WHERE operation = $1 AND key = $2`,
      [claim.operation, claim.key, JSON.stringify(result)],
    );
  }
}
