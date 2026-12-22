import {
  CASE_STOCK_ISSUE_SYNC,
  findCaseStockIssue,
  notifyCaseStockChanged,
  syncCaseStockIssue,
} from './case-stock-issue.notify';

const manager = {} as never;
const port = (enabled: Date | null) => ({
  enabledFrom: jest.fn(() => enabled),
  syncCase: jest.fn(),
  findByCase: jest.fn().mockResolvedValue({ id: 'i1', voucherNo: 'GSI-1' }),
  publishChanged: jest.fn(),
});
const refOf = (value: unknown) => ({ get: jest.fn(() => value) }) as never;

describe('case stock issue port', () => {
  it('stock: bật thì gọi syncCase với manager của lệnh và người thao tác', async () => {
    const p = port(new Date('2026-12-01'));
    const ref = refOf(p);
    await syncCaseStockIssue(ref, manager, 'c1', 'u1');
    expect(p.syncCase).toHaveBeenCalledWith(manager, 'c1', 'u1');
    expect((ref as any).get).toHaveBeenCalledWith(CASE_STOCK_ISSUE_SYNC, {
      strict: false,
    });
  });

  it('stock: người thao tác rỗng chuyển thành null', async () => {
    const p = port(new Date('2026-12-01'));
    await syncCaseStockIssue(refOf(p), manager, 'c1', '');
    expect(p.syncCase).toHaveBeenCalledWith(manager, 'c1', null);
  });

  it('stock: chưa đặt ngày bật thì không gọi syncCase', async () => {
    const p = port(null);
    await syncCaseStockIssue(refOf(p), manager, 'c1', 'u1');
    expect(p.syncCase).not.toHaveBeenCalled();
    expect(await findCaseStockIssue(refOf(p), 'c1')).toBeNull();
    expect(p.findByCase).not.toHaveBeenCalled();
  });

  it('stock: không có ModuleRef hoặc không có provider thì bỏ qua, không ném lỗi', async () => {
    await expect(
      syncCaseStockIssue(undefined, manager, 'c1'),
    ).resolves.toBeUndefined();
    const throwing = {
      get: () => {
        throw new Error('no provider');
      },
    } as never;
    await expect(
      syncCaseStockIssue(throwing, manager, 'c1'),
    ).resolves.toBeUndefined();
    expect(await findCaseStockIssue(throwing, 'c1')).toBeNull();
  });

  it('stock: provider trả về không đúng cổng (thiếu enabledFrom) thì bỏ qua', async () => {
    await expect(
      syncCaseStockIssue(refOf({ syncCase: jest.fn() }), manager, 'c1'),
    ).resolves.toBeUndefined();
  });

  it('stock: lỗi của syncCase ném ra để lệnh phiếu rollback', async () => {
    const p = port(new Date('2026-12-01'));
    p.syncCase.mockRejectedValueOnce(new Error('boom'));
    await expect(
      syncCaseStockIssue(refOf(p), manager, 'c1', 'u1'),
    ).rejects.toThrow('boom');
  });

  it('stock: findCaseStockIssue trả phiếu xuất liên kết khi bật', async () => {
    const p = port(new Date('2026-12-01'));
    expect(await findCaseStockIssue(refOf(p), 'c1', manager)).toMatchObject({
      id: 'i1',
    });
    expect(p.findByCase).toHaveBeenCalledWith('c1', manager);
  });

  it('stock: sau commit báo hạch toán kèm người thao tác khi tính năng bật', async () => {
    const p = port(new Date('2026-12-01'));
    await notifyCaseStockChanged(refOf(p), 'c1', 'u1');
    await notifyCaseStockChanged(refOf(p), 'c1');
    expect(p.publishChanged.mock.calls).toEqual([
      ['c1', 'u1'],
      ['c1', null],
    ]);
  });

  it('stock: báo sau commit không bao giờ ném lỗi và bỏ qua khi tắt', async () => {
    const on = port(new Date('2026-12-01'));
    on.publishChanged.mockRejectedValueOnce(new Error('bus'));
    await expect(
      notifyCaseStockChanged(refOf(on), 'c1', 'u1'),
    ).resolves.toBeUndefined();
    const off = port(null);
    await notifyCaseStockChanged(refOf(off), 'c1', 'u1');
    expect(off.publishChanged).not.toHaveBeenCalled();
    await expect(
      notifyCaseStockChanged(undefined, 'c1'),
    ).resolves.toBeUndefined();
  });
});
