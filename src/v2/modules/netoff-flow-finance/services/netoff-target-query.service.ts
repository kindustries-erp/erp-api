import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  TARGET_ALLOCATIONS_SQL,
  TARGET_SOURCE_IDS_SQL,
} from '../helpers/netoff-target.sql';
import { NetoffFlowCommandService } from './netoff-flow-command.service';

export interface NetoffTargetAllocationRow {
  id: string;
  source_id: string;
  amount: number;
  origin: string;
  source_type: 'BANK' | 'CASH';
  code: string;
  trans_date: string | null;
  description: string;
}

/** Đọc các phân bổ của một hóa đơn. Kéo dữ liệu V1 vào sổ trước khi đọc. */
@Injectable()
export class NetoffTargetQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: NetoffFlowCommandService,
  ) {}

  async allocations(targetId: string): Promise<NetoffTargetAllocationRow[]> {
    const sources = (await this.dataSource.query(TARGET_SOURCE_IDS_SQL, [
      targetId,
    ])) as { id: string }[];
    await this.flow.refresh(sources.map((s) => s.id));
    return this.dataSource.query(TARGET_ALLOCATIONS_SQL, [targetId]);
  }
}
