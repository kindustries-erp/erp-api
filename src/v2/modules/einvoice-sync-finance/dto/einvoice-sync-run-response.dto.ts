import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';

import {
  EINVOICE_SYNC_RUN_KINDS,
  EINVOICE_SYNC_RUN_STATUSES,
  type EinvoiceSyncRunKind,
  type EinvoiceSyncRunStatus,
  type EinvoiceSyncRunTrigger,
} from '../entities/einvoice-sync-run.types';

export class EinvoiceSyncRunResponseDto {
  @ApiProperty({ format: 'uuid', description: 'runId' })
  id: string;

  @ApiProperty({ enum: EINVOICE_SYNC_RUN_KINDS })
  kind: EinvoiceSyncRunKind;

  @ApiPropertyOptional({ enum: ['IN', 'OUT'], nullable: true })
  direction: string | null;

  @ApiProperty({ enum: ['manual', 'cron', 'hook'] })
  trigger: EinvoiceSyncRunTrigger;

  @ApiProperty({ enum: EINVOICE_SYNC_RUN_STATUSES })
  status: EinvoiceSyncRunStatus;

  @ApiProperty()
  current: number;

  @ApiProperty()
  total: number;

  @ApiPropertyOptional({ nullable: true })
  lastMessage: string | null;

  @ApiPropertyOptional({ nullable: true })
  currentItem: string | null;

  @ApiProperty({ description: 'seq của dòng log cuối đã lưu' })
  lastSeq: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  startedBy: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Tên người chạy' })
  startedByName: string | null;

  @ApiProperty()
  startedAt: string;

  @ApiPropertyOptional({ nullable: true })
  finishedAt: string | null;

  @ApiProperty()
  heartbeatAt: string;
}

export class EinvoiceSyncRunListResponseDto {
  @ApiProperty({ type: [EinvoiceSyncRunResponseDto] })
  items: EinvoiceSyncRunResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination: PaginationMetaDto;
}

export class EinvoiceSyncRunLineResponseDto {
  @ApiProperty()
  seq: number;

  @ApiProperty()
  stage: string;

  @ApiProperty({ enum: ['info', 'success', 'warn', 'error'] })
  level: string;

  @ApiProperty()
  message: string;

  @ApiPropertyOptional({ nullable: true })
  currentItem: string | null;

  @ApiPropertyOptional({ nullable: true })
  invoiceId: string | null;

  @ApiProperty()
  current: number;

  @ApiProperty()
  total: number;

  @ApiProperty()
  createdAt: string;
}

export class EinvoiceSyncRunLineListResponseDto {
  @ApiProperty({ type: [EinvoiceSyncRunLineResponseDto] })
  items: EinvoiceSyncRunLineResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination: PaginationMetaDto;
}
