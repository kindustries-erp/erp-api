import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

import type { FlowCommandMeta } from '../contracts/flow.contract';

/** Phần chung của body mọi lệnh ghi flow; DTO của từng lệnh kế thừa và thêm trường riêng. */
export class FlowCommandDto {
  @ApiPropertyOptional({
    description: 'true: chạy thử, trả kết quả và lỗi nhưng không ghi gì',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** `FlowCommandMeta` của lệnh chạy nội bộ (script, bước của luồng khác): không có khóa idempotency. */
export function internalFlowMeta(actorId: string | null): FlowCommandMeta {
  return { actorId, idempotencyKey: null, dryRun: false, note: null };
}

/** Dựng `FlowCommandMeta` từ body, header `Idempotency-Key` và người gọi. */
export function toFlowMeta(
  dto: FlowCommandDto,
  idempotencyKey: string,
  actorId: string | null | undefined,
): FlowCommandMeta {
  return {
    actorId: actorId ?? null,
    idempotencyKey,
    dryRun: dto.dryRun ?? false,
    note: dto.note?.trim() || null,
  };
}
