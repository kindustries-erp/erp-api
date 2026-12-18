import { toFlowMeta } from './flow-command.dto';

describe('toFlowMeta', () => {
  it('mặc định ghi thật, ghi chú rỗng thành null', () => {
    expect(toFlowMeta({ note: '  ' }, 'k1', undefined)).toEqual({
      actorId: null,
      idempotencyKey: 'k1',
      dryRun: false,
      note: null,
    });
  });

  it('giữ dryRun, cắt khoảng trắng ghi chú', () => {
    expect(toFlowMeta({ dryRun: true, note: ' sai ' }, 'k1', 'u1')).toEqual({
      actorId: 'u1',
      idempotencyKey: 'k1',
      dryRun: true,
      note: 'sai',
    });
  });
});
