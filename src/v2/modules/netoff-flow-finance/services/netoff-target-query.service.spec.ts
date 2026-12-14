import type { DataSource } from 'typeorm';

import {
  TARGET_ALLOCATIONS_SQL,
  TARGET_SOURCE_IDS_SQL,
} from '../helpers/netoff-target.sql';
import type { NetoffFlowCommandService } from './netoff-flow-command.service';
import { NetoffTargetQueryService } from './netoff-target-query.service';

describe('NetoffTargetQueryService', () => {
  it('kéo cấn trừ V1 của các dòng liên quan vào sổ rồi mới đọc', async () => {
    const order: string[] = [];
    const query = jest.fn(async (sql: string) => {
      order.push(sql);
      return sql === TARGET_SOURCE_IDS_SQL ? [{ id: 'v1' }, { id: 'v2' }] : [];
    });
    const flow = {
      refresh: jest.fn(async () => {
        order.push('refresh');
        return 0;
      }),
    };
    const service = new NetoffTargetQueryService(
      { query } as unknown as DataSource,
      flow as unknown as NetoffFlowCommandService,
    );

    await service.allocations('i1');

    expect(flow.refresh).toHaveBeenCalledWith(['v1', 'v2']);
    expect(order).toEqual([
      TARGET_SOURCE_IDS_SQL,
      'refresh',
      TARGET_ALLOCATIONS_SQL,
    ]);
  });
});
