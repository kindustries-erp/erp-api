import { InventoryMovementsGarageIssueCommandService } from './inventory-movements-garage-issue-command.service';

describe('InventoryMovementsGarageIssueCommandService', () => {
  it('xuất: mọi dòng là OUT, loại giao dịch ISSUE, mã chứng từ GARAGE_STOCK_ISSUE', () => {
    const service = new InventoryMovementsGarageIssueCommandService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ) as any;
    expect(
      service.resolveDirection({ itemCode: 'P1', itemName: 'x', qty: 1 }),
    ).toBe('OUT');
    expect(service.transactionType).toBe('ISSUE');
    expect(service.docType).toBe('GARAGE_STOCK_ISSUE');
  });
});

describe('InventoryMovementsGarageIssueCommandService.prepareLines', () => {
  it('phiếu xuất không tạo mã mới', async () => {
    const resolveLines = jest.fn().mockResolvedValue([]);
    const service = new InventoryMovementsGarageIssueCommandService(
      {} as never,
      {} as never,
      {} as never,
      { resolveLines } as never,
    ) as any;
    await service.prepareLines({}, []);
    expect(resolveLines).toHaveBeenCalledWith({}, [], { create: false });
  });
});

describe('InventoryMovementsGarageIssueCommandService.resolveBranchId', () => {
  it('trống thì chi nhánh mặc định của garage, có chọn thì giữ', async () => {
    const service = new InventoryMovementsGarageIssueCommandService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ) as any;
    const m = {
      query: jest.fn().mockResolvedValue([{ id: 'pq', name: 'Phổ Quang' }]),
    };
    await expect(service.resolveBranchId(m, null)).resolves.toBe('pq');
    await expect(service.resolveBranchId(m, 'dt')).resolves.toBe('dt');
  });
});
