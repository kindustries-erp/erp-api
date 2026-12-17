import { toReconBatchItem } from './reconciliation.mapper';

describe('toReconBatchItem', () => {
  it('đếm thay đổi, tên người làm không có thì null, không lộ ảnh chụp', () => {
    const item = toReconBatchItem(
      { id: 'b1', changes: [{}, {}], actorId: null, snapshot: {} } as never,
      new Map(),
    );
    expect(item).toMatchObject({ changeCount: 2, actorName: null });
    expect(item).not.toHaveProperty('snapshot');
  });
});
