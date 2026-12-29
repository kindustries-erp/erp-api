import { CaseLinkedInvoiceCommandService } from './case-linked-invoice-command.service';

const build = (enabled: Date | null) => {
  const stock = {
    enabledFrom: jest.fn(() => enabled),
    syncCase: jest.fn(),
    findByCase: jest.fn(),
    publishChanged: jest.fn(),
  };
  const service = new CaseLinkedInvoiceCommandService(
    {} as never,
    {} as never,
    {} as never,
    { get: () => stock } as never,
  );
  return { service, stock };
};

describe('CaseLinkedInvoiceCommandService.afterCommit', () => {
  it('gắn hoặc gỡ hóa đơn: báo hạch toán dựng lại bút toán kho của phiếu (cờ hóa đơn có thể đổi)', async () => {
    const { service, stock } = build(new Date('2026-12-01'));
    await service.afterCommit('c1', { excludeFromDebt: null });
    expect(stock.publishChanged).toHaveBeenCalledWith('c1', null);
  });

  it('tính năng trừ kho chưa bật: không báo', async () => {
    const { service, stock } = build(null);
    await service.afterCommit('c1', { excludeFromDebt: null });
    expect(stock.publishChanged).not.toHaveBeenCalled();
  });

  it('cổng kho lỗi không làm hỏng lệnh đã commit', async () => {
    const { service, stock } = build(new Date('2026-12-01'));
    stock.publishChanged.mockRejectedValueOnce(new Error('bus'));
    await expect(
      service.afterCommit('c1', { excludeFromDebt: null }),
    ).resolves.toBeUndefined();
  });
});
